import { fresh, expect, text, mockState, waitSynced, refreshNow } from './helpers.mjs';

export const tests = [
  {
    name: 'program: next-workout weight override shows on home, undo restores it; exercise and rest edits save',
    fn: async ({ page, base, shot }) => {
      await fresh(page, base, { hash: '#/program', waitFor: '.program' });
      const next = page.locator('[data-fk="prog-A1:nx"]');
      expect((await next.inputValue()) === '50', 'planned 50');
      await next.fill('55');
      await next.press('Enter');
      await page.locator('[data-next="A1"] [data-action="undo-override"]').waitFor();
      await shot('program');
      await waitSynced(page);
      let st = await mockState(page);
      expect(st.db.weight_overrides.some((o) => o.slot_code === 'A1' && o.week_no === 1 && Number(o.weight_kg) === 55), 'override row for week 1');

      // "Başka…" keeps the current name in the text field, focused and selected (nothing is saved yet).
      await page.locator('[data-fk="prog-A2:sel"]').selectOption('__other');
      const txt = page.locator('[data-fk="prog-A2:txt"]');
      await txt.waitFor();
      expect((await txt.inputValue()) === 'Fixture Bravo', `custom field prefilled: ${await txt.inputValue()}`);
      await page.waitForFunction(() => document.activeElement?.dataset?.fk === 'prog-A2:txt');
      expect(await page.evaluate(() => document.activeElement.selectionEnd - document.activeElement.selectionStart === 'Fixture Bravo'.length), 'name selected');
      await page.keyboard.press('Escape');

      // Exercise change from the select.
      await page.locator('[data-fk="prog-A1:sel"]').selectOption('Fixture Alpha 2');
      // Rest seconds.
      const g1 = page.locator('[data-fk="rest-G1"]');
      await g1.fill('180');
      await g1.press('Enter');
      await waitSynced(page);
      st = await mockState(page);
      const cfg = st.db.programs.find((p) => p.status === 'active').config;
      expect(cfg.restSeconds.G1 === 180, 'rest seconds saved');
      expect(cfg.slots.find((s) => s.code === 'A1').exercise === 'Fixture Alpha 2', 'exercise saved');

      await page.click('.nav__item[data-nav="home"]');
      await page.waitForSelector('.home');
      expect((await text(page, '[data-planned="A1"]')) === '55 kg', 'home shows the override');
      expect((await text(page, '.ex-list__item[data-slot="A1"] .ex-list__name')) === 'Fixture Alpha 2', 'home shows the new exercise');

      await page.click('.nav__item[data-nav="program"]');
      await page.waitForSelector('.program');
      await page.click('[data-next="A1"] [data-action="undo-override"]');
      await page.waitForFunction(() => document.querySelector('[data-fk="prog-A1:nx"]')?.value === '50');
      await waitSynced(page);
      st = await mockState(page);
      expect(!st.db.weight_overrides.some((o) => o.slot_code === 'A1'), 'override removed');
    },
  },
  {
    name: 'week view: set and Kg cells edit in place and persist after reload',
    projects: ['desktop'],
    fn: async ({ page, base, shot }) => {
      await fresh(page, base, { hash: '#/week/1', waitFor: '.week' });
      const s1 = page.locator('[data-fk="wk-1-A1-s1"]');
      await s1.click();
      await s1.fill('6');
      await s1.press('Enter');
      // Enter moves to the next cell.
      await page.waitForFunction(() => document.activeElement?.dataset?.fk === 'wk-1-A1-s2');
      await page.keyboard.type('5');
      await page.keyboard.press('Enter');
      // Esc cancels an edit.
      await page.keyboard.type('9');
      await page.keyboard.press('Escape');
      const dbg = await page.evaluate(() => ({ v: document.querySelector('[data-fk="wk-1-A1-s3"]').value, s2: document.querySelector('[data-fk="wk-1-A1-s2"]').value, a: document.activeElement?.dataset?.fk }));
      expect(dbg.v === '', `Esc restored the empty cell ${JSON.stringify(dbg)}`);

      // A non-number keeps the focus and says why; Esc puts the cell back.
      const s4 = page.locator('[data-fk="wk-1-A1-s4"]');
      await s4.click();
      await s4.fill('x');
      await s4.press('Enter');
      expect((await page.evaluate(() => document.activeElement?.dataset?.fk)) === 'wk-1-A1-s4', 'focus stays on the invalid cell');
      expect((await s4.getAttribute('aria-invalid')) === 'true', 'invalid cell marked');
      await page.locator('.toast--error').waitFor();
      await s4.press('Escape');
      expect((await s4.inputValue()) === '', 'Esc cleared the invalid entry');

      const kg = page.locator('[data-fk="wk-1-A1-kg"]');
      await kg.fill('52,5');
      await kg.press('Enter');
      await waitSynced(page);
      const r = await refreshNow(page);
      expect(r === 'unchanged', `own Kg edit read back is unchanged, got ${r}`);
      await shot('week-edited');

      await page.reload();
      await page.waitForSelector('.week');
      expect((await page.locator('[data-fk="wk-1-A1-s1"]').inputValue()) === '6', 'set 1 persisted');
      expect((await page.locator('[data-fk="wk-1-A1-s2"]').inputValue()) === '5', 'set 2 persisted');
      const kgv = await page.locator('[data-fk="wk-1-A1-kg"]').inputValue();
      expect(kgv === '52,5', `Kg persisted: ${kgv} ${JSON.stringify((await mockState(page)).db.set_logs)} ${JSON.stringify((await mockState(page)).db.weight_overrides)}`);
      const st = await mockState(page);
      const a1 = st.db.set_logs.filter((s) => s.slot_code === 'A1');
      expect(a1.length === 2 && a1.every((s) => Number(s.weight_kg) === 52.5), `logged sets carry the edited weight ${JSON.stringify(a1.map((r) => [r.set_no, r.reps, r.weight_kg]))}`);

      // Kg on a row without logs writes a weight override for that week.
      const b1 = page.locator('[data-fk="wk-1-B1-kg"]');
      await b1.fill('70');
      await b1.press('Enter');
      await waitSynced(page);
      const st2 = await mockState(page);
      expect(st2.db.weight_overrides.some((o) => o.slot_code === 'B1' && o.week_no === 1 && Number(o.weight_kg) === 70), 'override written');
    },
  },
  {
    name: 'week view: editing the reps of a logged set keeps its weight and logged_at',
    projects: ['desktop'],
    fn: async ({ page, base }) => {
      const sets = [
        { week_no: 1, workout_code: 'A', slot_code: 'A1', set_no: 1, weight_kg: 50, reps: 5, logged_at: '2026-12-20T08:00:00.000Z' },
        { week_no: 1, workout_code: 'A', slot_code: 'A1', set_no: 2, weight_kg: 50, reps: 5, logged_at: '2026-12-20T08:03:00.000Z' },
        { week_no: 1, workout_code: 'A', slot_code: 'A1', set_no: 3, weight_kg: 52.5, reps: 5, logged_at: '2026-12-20T08:06:00.000Z' },
      ];
      await fresh(page, base, { history: { sets }, hash: '#/week/1', waitFor: '.week' });
      const before = (await mockState(page)).db.set_logs.find((s) => s.slot_code === 'A1' && s.set_no === 1);
      expect(Number(before.weight_kg) === 50, 'seeded set 1 at 50 kg');
      expect((await page.locator('[data-fk="wk-1-A1-kg"]').inputValue()) === '52,5', 'row Kg is the last set weight');
      const s1 = page.locator('[data-fk="wk-1-A1-s1"]');
      await s1.click();
      await s1.fill('7');
      await s1.press('Enter');
      await waitSynced(page);
      await page.reload();
      await page.waitForSelector('.week');
      expect((await page.locator('[data-fk="wk-1-A1-s1"]').inputValue()) === '7', 'reps persisted');
      const after = (await mockState(page)).db.set_logs.find((s) => s.slot_code === 'A1' && s.set_no === 1);
      expect(after.reps === 7, `reps 7: ${JSON.stringify(after)}`);
      expect(Number(after.weight_kg) === Number(before.weight_kg), `weight unchanged: ${before.weight_kg} → ${after.weight_kg}`);
      expect(after.logged_at === before.logged_at, `logged_at kept: ${before.logged_at} → ${after.logged_at}`);
    },
  },
  {
    name: 'week view on the phone is read-only',
    projects: ['mini'],
    fn: async ({ page, base, shot }) => {
      await fresh(page, base, { hash: '#/week/1', waitFor: '.week' });
      expect((await page.locator('.week input').count()) === 0, 'no inputs on the phone');
      expect((await page.locator('.wblock').count()) === 3, 'three blocks');
      await shot('week-phone');
      await page.click('.week__switch [data-value="13"]');
      await page.waitForFunction(() => document.querySelectorAll('.wblock').length === 2);
      await shot('rest-week-phone');
    },
  },
];
