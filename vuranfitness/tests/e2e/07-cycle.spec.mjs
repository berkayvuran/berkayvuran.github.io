import { fresh, expect, text, mockState, confirm, waitSynced } from './helpers.mjs';
import { FIXTURE_PROGRAM_CONFIG } from '../fixtures/program.fixture.js';

function finishedWeeks(n) {
  const workouts = [];
  for (let w = 1; w <= n; w++) {
    for (const code of ['A', 'B', 'C']) {
      workouts.push({ week_no: w, workout_code: code, started_at: '2026-10-01T08:00:00Z', finished_at: '2026-10-01T09:00:00Z', skipped: false });
    }
  }
  return workouts;
}

/** Weeks 1..12 and the rest week finished, A1 logged at the given weights (4 sets of 5). */
function completedCycle(a1Weeks) {
  const workouts = finishedWeeks(12);
  workouts.push({ week_no: 13, workout_code: 'R1', started_at: '2026-12-01T08:00:00Z', finished_at: '2026-12-01T09:00:00Z' });
  workouts.push({ week_no: 13, workout_code: 'R2', started_at: '2026-12-02T08:00:00Z', finished_at: '2026-12-02T09:00:00Z' });
  const sets = a1Weeks.flatMap(({ week, kg }) => [1, 2, 3, 4].map((n) => ({ week_no: week, workout_code: 'A', slot_code: 'A1', set_no: n, weight_kg: kg, reps: 5 })));
  return { workouts, sets };
}

/** Expected fresh-start weight of A1 as UI text: MROUND(epley(w, r) * 0.85 * startFactor, 2.5). */
function freshStartText(weightKg, reps) {
  const factor = FIXTURE_PROGRAM_CONFIG.slots.find((s) => s.code === 'A1').startFactor;
  const epley = weightKg * reps * 0.0333 + weightKg;
  const kg = Math.round((epley * 0.85 * factor) / 2.5) * 2.5;
  return `${String(kg).replace('.', ',')} kg`;
}

export const tests = [
  {
    name: 'rest week: two rest workouts at 70 %, a rest session has no next-week line',
    fn: async ({ page, base, shot }) => {
      const workouts = finishedWeeks(12);
      // Week 12 A1 logged at 60 kg → rest weight mround(42, 2.5) = 42,5.
      const sets = [1, 2, 3, 4].map((n) => ({ week_no: 12, workout_code: 'A', slot_code: 'A1', set_no: n, weight_kg: 60, reps: 5 }));
      await fresh(page, base, { history: { workouts, sets }, hash: '#/home', waitFor: '.home' });
      expect((await text(page, '.home__week')) === 'Dinlenme haftası', 'rest week header');
      expect((await page.locator('.wcard').count()) === 2, 'two rest cards');
      expect((await text(page, '[data-planned="R1_1"]')) === '42,5 kg', '70 % of week 12');
      await shot('rest-week-home');
      await page.click('.wcard[data-workout="R1"] [data-action="start"]');
      await page.waitForSelector('.wo .ex[data-slot="R1_1"]');
      expect((await page.locator('.ex__last').count()) === 0, 'no last-week line in the rest week');
      await page.click('.set[data-set="1"] .set__check');
      await page.locator('.set[data-set="1"].is-done').waitFor();
      await page.click('.rest:not([hidden]) .rest__skip');
      await page.click('[data-action="finish"]');
      await confirm(page);
      await page.waitForSelector('.summary');
      expect((await page.locator('.summary .next').count()) === 0, 'no next-week line for rest workouts');
      await shot('rest-summary');
    },
  },
  {
    name: 'cycle complete: celebration card, fresh start turns week 12 into the new test set',
    fn: async ({ page, base, shot }) => {
      await fresh(page, base, { history: completedCycle([{ week: 12, kg: 62.5 }]), hash: '#/home', waitFor: '.home' });
      await page.locator('.celebrate').waitFor();
      expect((await text(page, '.celebrate__title')) === 'Döngü tamamlandı', 'celebration title');
      await shot('cycle-complete');
      await page.click('[data-action="new-cycle"]');
      await page.locator('.sheet [data-action="new-cycle-confirm"]').waitFor();
      expect(await page.locator('.sheet input[data-option="fresh"]').isChecked(), 'fresh start is the default');
      expect(!(await page.locator('.sheet input[data-option="week10"]').isChecked()), 'week 10 not selected');
      await shot('new-cycle-sheet');
      await page.click('.sheet [data-action="new-cycle-confirm"]');
      await page.waitForSelector('.sheet-root', { state: 'detached' });
      await page.waitForFunction(() => document.querySelector('.home__week')?.textContent === 'Hafta 1 / 12');
      expect((await text(page, '.home .eyebrow')) === 'Döngü 2', 'cycle 2');
      expect((await text(page, '[data-planned="A1"]')) === freshStartText(62.5, 5), `fresh start weight ${freshStartText(62.5, 5)}`);
      await waitSynced(page);
      const st = await mockState(page);
      expect(st.db.programs.filter((p) => p.status === 'active').length === 1, 'one active program');
      expect(st.db.programs.some((p) => p.status === 'completed'), 'old cycle completed');
      const a1 = st.db.programs.find((p) => p.status === 'active').config.slots.find((sl) => sl.code === 'A1');
      expect(a1.test.weightKg === 62.5 && a1.test.reps === 5 && a1.startWeightManual === false, 'A1 test = week 12 set, not manual');
      await page.evaluate(() => { location.hash = '#/program'; });
      await page.waitForSelector('[data-fk="prog-A1:tw"]');
      expect((await page.locator('[data-fk="prog-A1:tw"]').first().inputValue()) === '62,5', 'program shows the new test weight');
      expect((await page.locator('[data-fk="prog-A1:tr"]').first().inputValue()) === '5', 'program shows the new test reps');
    },
  },
  {
    name: 'cycle complete: continue from week 10 starts at the week-10 working weight',
    fn: async ({ page, base }) => {
      await fresh(page, base, { history: completedCycle([{ week: 10, kg: 57.5 }, { week: 12, kg: 62.5 }]), hash: '#/home', waitFor: '.home' });
      await page.locator('.celebrate').waitFor();
      await page.click('[data-action="new-cycle"]');
      await page.locator('.sheet input[data-option="week10"]').check();
      await page.click('.sheet [data-action="new-cycle-confirm"]');
      await page.waitForSelector('.sheet-root', { state: 'detached' });
      await page.waitForFunction(() => document.querySelector('.home__week')?.textContent === 'Hafta 1 / 12');
      expect((await text(page, '[data-planned="A1"]')) === '57,5 kg', 'starts at the week-10 weight');
      await waitSynced(page);
      const st = await mockState(page);
      const a1 = st.db.programs.find((p) => p.status === 'active').config.slots.find((sl) => sl.code === 'A1');
      expect(a1.startWeightManual === true && a1.test.weightKg === null && a1.test.reps === null, 'manual start, test cleared');
      // A2 was never logged: its planned week-10 weight (the old start weight) via store.plannedWeight.
      const a2 = st.db.programs.find((p) => p.status === 'active').config.slots.find((sl) => sl.code === 'A2');
      const a2Start = FIXTURE_PROGRAM_CONFIG.slots.find((sl) => sl.code === 'A2').startWeightKg;
      expect(a2.startWeightKg === a2Start && a2.startWeightManual === true && a2.test.weightKg === null, 'A2 from the planned week-10 weight');
    },
  },
];
