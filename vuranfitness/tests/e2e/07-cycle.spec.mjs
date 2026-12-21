import { fresh, expect, text, mockState, confirm, waitSynced } from './helpers.mjs';

function finishedWeeks(n) {
  const workouts = [];
  for (let w = 1; w <= n; w++) {
    for (const code of ['A', 'B', 'C']) {
      workouts.push({ week_no: w, workout_code: code, started_at: '2026-10-01T08:00:00Z', finished_at: '2026-10-01T09:00:00Z', skipped: false });
    }
  }
  return workouts;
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
    name: 'cycle complete: celebration card, new cycle starts at week 1 with the last weights',
    fn: async ({ page, base, shot }) => {
      const workouts = finishedWeeks(12);
      workouts.push({ week_no: 13, workout_code: 'R1', started_at: '2026-12-01T08:00:00Z', finished_at: '2026-12-01T09:00:00Z' });
      workouts.push({ week_no: 13, workout_code: 'R2', started_at: '2026-12-02T08:00:00Z', finished_at: '2026-12-02T09:00:00Z' });
      const sets = [1, 2, 3, 4].map((n) => ({ week_no: 12, workout_code: 'A', slot_code: 'A1', set_no: n, weight_kg: 62.5, reps: 5 }));
      await fresh(page, base, { history: { workouts, sets }, hash: '#/home', waitFor: '.home' });
      await page.locator('.celebrate').waitFor();
      expect((await text(page, '.celebrate__title')) === 'Döngü tamamlandı!', 'celebration title');
      await shot('cycle-complete');
      await page.click('[data-action="new-cycle"]');
      await confirm(page);
      await page.waitForFunction(() => document.querySelector('.home__week')?.textContent === 'Hafta 1 / 12');
      expect((await text(page, '.home .eyebrow')) === 'Döngü 2', 'cycle 2');
      expect((await text(page, '[data-planned="A1"]')) === '62,5 kg', 'starts from the last working weight');
      await waitSynced(page);
      const st = await mockState(page);
      expect(st.db.programs.filter((p) => p.status === 'active').length === 1, 'one active program');
      expect(st.db.programs.some((p) => p.status === 'completed'), 'old cycle completed');
    },
  },
];
