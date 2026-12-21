import { fresh, expect, text, mockState, confirm, waitSynced, refreshNow } from './helpers.mjs';

async function skipRestIfShown(page) {
  const rest = page.locator('.rest:not([hidden])');
  if (await rest.count()) {
    await rest.locator('.rest__skip').click();
    await page.locator('.rest:not([hidden])').waitFor({ state: 'detached' }).catch(() => {});
    await page.waitForFunction(() => !document.querySelector('.rest:not([hidden])'));
  }
}

export const tests = [
  {
    name: 'a touch that becomes a scroll (pointercancel) does not change the stepper',
    projects: ['mini'],
    fn: async ({ page, base }) => {
      await fresh(page, base, { hash: '#/workout/A', waitFor: '.wo .ex[data-slot="A1"]' });
      const before = await page.locator('.ex__weight .stepper__num').textContent();
      await page.locator('.ex__weight .stepper__btn--plus').evaluate((btn) => {
        const opts = { pointerId: 7, pointerType: 'touch', button: 0, isPrimary: true, bubbles: true, cancelable: true };
        btn.dispatchEvent(new PointerEvent('pointerdown', opts));
        btn.dispatchEvent(new PointerEvent('pointercancel', opts));
      });
      expect((await page.locator('.ex__weight .stepper__num').textContent()) === before, 'weight unchanged after cancel');
      const set1 = page.locator('.set[data-set="1"] .stepper__btn--minus');
      const reps = await page.locator('.set[data-set="1"] .stepper__num').textContent();
      await set1.evaluate((btn) => {
        const opts = { pointerId: 8, pointerType: 'touch', button: 0, isPrimary: true, bubbles: true, cancelable: true };
        btn.dispatchEvent(new PointerEvent('pointerdown', opts));
        btn.dispatchEvent(new PointerEvent('pointercancel', opts));
      });
      expect((await page.locator('.set[data-set="1"] .stepper__num').textContent()) === reps, 'reps unchanged after cancel');
    },
  },
  {
    name: 'workout A: stepper, sets, rest timer, finish, summary, home, skip B',
    fn: async ({ page, base, shot }) => {
      await fresh(page, base, { hash: '#/home', waitFor: '.home' });
      await page.click('.wcard [data-action="start"]');
      await page.waitForSelector('.wo .ex[data-slot="A1"]');
      expect((await text(page, '.wo__pos-text')) === '1 / 6', 'position 1 / 6');
      expect((await page.locator('.ex__last').count()) === 0, 'no last-week line without an earlier record');
      expect((await page.locator('[data-action="finish"]').count()) === 0, 'finish hidden while nothing is logged');
      expect((await page.locator('.chip--warm').count()) === 3, 'three warm-up chips');
      // Rep labels come from the program config (fixture: 6 / 4 / 2) and sit next to the weight.
      expect((await text(page, '.chip--warm >> nth=0')).replace(/\s+/g, '') === '30×6', 'first warm-up chip shows weight and reps');
      expect((await text(page, '.chip--warm >> nth=2')).replace(/\s+/g, '') === '42,5×2', 'third warm-up chip shows weight and reps');
      // Before any ✓ the rest hint says what the timer will do; it hides while a rest runs.
      expect((await text(page, '[data-rest-hint]')).includes('2:30'), 'rest hint names the G1 rest (150 s)');
      expect(await page.locator('[data-rest-hint]').isVisible(), 'rest hint visible before the first set');

      // Working weight: one tap on + is exactly one step.
      await page.click('.ex__weight .stepper__btn--plus');
      await page.waitForFunction(() => document.querySelector('.ex__weight .stepper__num')?.textContent === '52,5');
      await shot('exercise');

      // Last set: 5 → 8 with three taps.
      const set4 = page.locator('.set[data-set="4"]');
      for (let i = 0; i < 3; i++) await set4.locator('.stepper__btn--plus').click();
      expect((await set4.locator('.stepper__num').textContent()) === '8', 'set 4 reps 8');

      await page.click('.set[data-set="1"] .set__check');
      await page.locator('.rest:not([hidden])').waitFor();
      const clock = await text(page, '.rest:not([hidden]) .rest__clock');
      expect(/^2:(2|3)\d$/.test(clock), `rest counts down from 2:30 (G1 = 150 s), got ${clock}`);
      await page.locator('.set[data-set="1"].is-done').waitFor();
      // The strip says what comes next (set 2 at the working weight, its target reps) and skips with "Geç".
      expect((await text(page, '.rest:not([hidden]) .rest__next')) === 'Set 2 · 52,5 kg × 5', `next line: ${await text(page, '.rest:not([hidden]) .rest__next')}`);
      expect((await text(page, '.rest:not([hidden]) .rest__skip')) === 'Geç', 'skip says Geç');
      expect((await page.locator('[data-action="finish"]').count()) === 1, 'finish shown once a set is logged');
      // A logged set folds to one line with its result.
      expect((await text(page, '.set[data-set="1"] .set__result')).replace(/\s+/g, ' ') === '5 tekrar · 52,5 kg', 'set 1 folded');
      await page.waitForTimeout(400); // let the panel's entry animation finish for the screenshot
      expect(!(await page.locator('[data-rest-hint]').isVisible()), 'rest hint hidden while the rest runs');
      await shot('rest-timer');
      await page.click('.rest:not([hidden]) [aria-label="Dinlenmeye 30 saniye ekle"]');
      expect((await text(page, '.rest:not([hidden]) .rest__clock')).startsWith('2:5') || (await text(page, '.rest:not([hidden]) .rest__clock')).startsWith('3:0'), '+30 s');
      await skipRestIfShown(page);
      expect(await page.locator('.set[data-set="1"]').evaluate((el) => el.classList.contains('is-done')), 'set 1 done');

      for (const n of [2, 3, 4]) {
        await page.click(`.set[data-set="${n}"] .set__check`);
        await page.locator(`.set[data-set="${n}"].is-done`).waitFor();
        await skipRestIfShown(page);
      }
      await shot('exercise-done');

      // Timer keeps running across exercises: start one, move on, the compact chip shows it.
      await page.click('.chip--warm >> nth=0');
      await page.locator('.rest:not([hidden])').waitFor();
      await page.click('[data-action="next"]');
      await page.waitForSelector('.ex[data-slot="A2"]');
      // The chip back to A1 sits in the dock (not in the header).
      await page.locator('.wo__dock .rest-chip:not([hidden])').waitFor();
      expect((await page.locator('.wo__bar .rest-chip').count()) === 0, 'no rest chip in the header');
      expect((await page.locator('.rest:not([hidden])').count()) === 0, 'the strip stays with A1');
      expect((await text(page, '.wo__dock .rest-chip__name')) === 'Fixture Alpha', 'chip names the resting exercise');
      await shot('next-exercise-compact-timer');
      await page.click('.wo__dock .rest-chip');
      await page.waitForSelector('.ex[data-slot="A1"]');
      await skipRestIfShown(page);

      // Finish with missing sets → confirm.
      await page.click('[data-action="finish"]');
      await page.locator('.sheet--confirm').waitFor();
      const finishText = await text(page, '.sheet--confirm .sheet__text');
      expect(finishText.includes('set kaydedilmedi'), 'missing sets warned');
      expect(finishText.includes('aynen taşınır') && !finishText.includes('%10'), 'untouched exercises carry over, nothing drops (A1 last set logged)');
      await confirm(page);
      await page.waitForSelector('.summary');
      expect((await text(page, '.summary__saved')).includes('eksikti'), 'summary says sets were missing');
      const next = page.locator('.sum-card[data-slot="A1"] .next');
      expect((await next.getAttribute('data-delta')) === 'up', 'arrow up');
      expect((await next.locator('.next__reason').textContent()).includes('Son set 8 ≥ 5'), 'reason in Excel terms');
      expect((await next.locator('.next__kg').textContent()) === '54,5 kg', 'next week 54,5 kg');
      expect((await text(page, '.sum-card[data-slot="A1"] .sum-card__sets')) === '5 / 5 / 5 / 8 @ 52,5 kg', 'sets line');
      expect((await page.locator('.sum-card[data-slot="A1"] .sum-card__1rm').count()) === 1, '1RM for G1');
      await shot('summary');

      await waitSynced(page);
      const st = await mockState(page);
      const a1 = st.db.set_logs.filter((s) => s.slot_code === 'A1' && s.week_no === 1);
      expect(a1.length === 4 && a1.every((s) => Number(s.weight_kg) === 52.5), 'four A1 sets at 52,5 kg');
      expect(st.db.workouts.some((w) => w.workout_code === 'A' && w.finished_at), 'workout A finished');

      await page.click('[data-action="summary-home"]');
      await page.waitForSelector('.home');
      expect((await page.locator('.pill[data-code="A"]').getAttribute('data-state')) === 'done', 'A done on home');

      // The "Başka seç" sheet only starts workouts; B (now suggested) is skipped from its card.
      await page.click('[data-action="pick"]');
      await page.locator('.pick-list__item[data-workout="B"]').waitFor();
      await page.waitForTimeout(350);
      await shot('pick-sheet');
      await page.keyboard.press('Escape');
      await page.waitForSelector('.sheet-root', { state: 'detached' });
      expect((await page.locator('.wcard--primary').getAttribute('data-workout')) === 'B', 'B is suggested after A');
      await page.click('.wcard--primary [data-action="skip"]');
      await page.locator('.sheet--confirm').waitFor();
      await confirm(page);
      await page.waitForFunction(() => document.querySelector('.pill[data-code="B"]')?.dataset.state === 'skipped');
      expect((await page.locator('.wcard--primary').getAttribute('data-workout')) === 'C', 'C is suggested next');
      await shot('home-a-done-b-skipped');
    },
  },
  {
    name: 'bodyweight slot logs reps only; overview sheet jumps; reload keeps the session',
    fn: async ({ page, base, shot }) => {
      await fresh(page, base, { hash: '#/workout/A', waitFor: '.wo' });
      if (await page.locator('[data-action="overview"]').isVisible()) {
        await page.click('[data-action="overview"]');
        await page.click('.sheet .ov-list__item:nth-child(5) .ov-list__btn');
      } else {
        await page.click('.wo__overview .ov-list__item:nth-child(5) .ov-list__btn');
      }
      await page.waitForSelector('.ex[data-slot="A5"]');
      expect(await page.locator('.ex__weight--bw').isVisible(), 'bodyweight block');
      expect((await page.locator('.ex[data-slot="A5"] .stepper--xl').count()) === 0, 'no weight stepper');
      await page.click('.set[data-set="1"] .set__check');
      await page.locator('.set[data-set="1"].is-done').waitFor();
      await waitSynced(page);
      const st = await mockState(page);
      const row = st.db.set_logs.find((s) => s.slot_code === 'A5');
      expect(row && row.weight_kg === null && row.reps === 10, `bodyweight set saved with null weight: ${JSON.stringify(row)} ${JSON.stringify(st.db.set_logs)} ${JSON.stringify(st.queue)}`);
      await page.reload();
      await page.waitForSelector('.ex[data-slot="A5"]');
      expect(await page.locator('.set[data-set="1"]').evaluate((el) => el.classList.contains('is-done')), 'logged set survives reload');
      await page.goto(page.url().replace('#/workout/A', '#/home'));
      await page.waitForSelector('.banner');
      expect((await text(page, '.banner__text')).startsWith('Antrenman A sürüyor'), 'active workout banner');
      await shot('banner');
    },
  },
  {
    name: 'opening a workout from the picker does not start it; the first set does',
    fn: async ({ page, base }) => {
      await fresh(page, base, { hash: '#/home', waitFor: '.home' });
      await page.click('[data-action="pick"]');
      await page.locator('.pick-list__item[data-workout="B"] [data-action="pick-start"]').click();
      await page.waitForSelector('.wo .ex[data-slot="B1"]');
      await waitSynced(page);
      let st = await mockState(page);
      expect(!st.db.workouts.some((w) => w.workout_code === 'B' && w.started_at), `opening B wrote no started_at ${JSON.stringify(st.db.workouts)}`);

      // Back home without a set: B is still open, no "sürüyor" banner.
      await page.click('.wo__bar a.icon-btn');
      await page.waitForSelector('.home');
      expect((await page.locator('.banner').count()) === 0, 'no banner for an opened, unstarted workout');
      expect((await page.locator('.pill[data-code="B"]').getAttribute('data-state')) === 'open', 'B still open');

      await page.goto(page.url().replace('#/home', '#/workout/B'));
      await page.waitForSelector('.wo .ex[data-slot="B1"]');
      await page.click('.set[data-set="1"] .set__check');
      await page.locator('.set[data-set="1"].is-done').waitFor();
      await waitSynced(page);
      st = await mockState(page);
      expect(st.db.workouts.some((w) => w.workout_code === 'B' && w.started_at), 'the first set started B');
    },
  },
  {
    name: 'a logged set folds and opens again for a correction; the last exercise finishes from the bottom bar',
    fn: async ({ page, base }) => {
      await fresh(page, base, { hash: '#/workout/A', waitFor: '.wo .ex[data-slot="A1"]' });
      await page.click('.set[data-set="1"] .set__check');
      await page.locator('.set[data-set="1"].set--compact').waitFor();
      await skipRestIfShown(page);
      expect((await page.locator('.set[data-set="1"] .stepper').count()) === 0, 'folded row has no stepper');
      await page.click('.set[data-set="1"] .set__summary');
      await page.locator('.set[data-set="1"] .stepper').waitFor();
      await page.click('.set[data-set="1"] .stepper__btn--plus');
      await page.waitForFunction(() => document.querySelector('.set[data-set="1"] .set__check')?.classList.contains('is-dirty'));
      await page.click('.set[data-set="1"] .set__check');
      await page.locator('.set[data-set="1"].set--compact').waitFor();
      expect((await text(page, '.set[data-set="1"] .set__result')).startsWith('6 tekrar'), 'corrected reps shown');
      expect((await page.locator('.rest:not([hidden])').count()) === 0, 'a correction starts no rest');
      await waitSynced(page);
      const st = await mockState(page);
      expect(st.db.set_logs.filter((s) => s.slot_code === 'A1' && s.set_no === 1).map((s) => s.reps).join() === '6', 'correction saved once');

      // Last exercise: "Sonraki" becomes "Antrenmanı bitir".
      if (await page.locator('[data-action="overview"]').isVisible()) {
        await page.click('[data-action="overview"]');
        await page.click('.sheet .ov-list__item:last-child .ov-list__btn');
      } else {
        await page.click('.wo__overview .ov-list__item:last-child .ov-list__btn');
      }
      await page.waitForSelector('.ex[data-slot="A6"]');
      expect((await page.locator('.wo__nav [data-action="next"]').count()) === 0, 'no next on the last exercise');
      expect((await text(page, '[data-action="finish-nav"]')) === 'Antrenmanı bitir', 'finish in the bottom bar');
      await page.click('[data-action="finish-nav"]');
      await page.locator('.sheet--confirm').waitFor();
      await confirm(page);
      await page.waitForSelector('.summary');
      expect((await text(page, '[data-action="summary-home"]')) === "Bugün'e dön", 'summary goes back to Bugün');
    },
  },
  {
    name: 'exercise note: typing does not re-render, blur saves it quietly',
    fn: async ({ page, base }) => {
      await fresh(page, base, { hash: '#/workout/A', waitFor: '.wo .ex[data-slot="A1"]' });
      await page.click('.set[data-set="1"] .set__check');
      await page.locator('.set[data-set="1"].is-done').waitFor();
      await skipRestIfShown(page);
      await waitSynced(page);
      let r = await refreshNow(page);
      expect(r === 'unchanged', `own set read back is unchanged, got ${r}`);
      await page.click('.ex__notes-sum');
      const note = page.locator('.ex__notes textarea');
      await note.evaluate((el) => { el.dataset.mark = '1'; });
      await note.click();
      await page.keyboard.type('Dirsek ağrısı');
      await page.waitForTimeout(900); // longer than the old 700 ms debounce: typing must not save or re-render
      expect((await page.locator('.ex__notes textarea[data-mark="1"]').count()) === 1, 'same textarea while typing');
      expect(await note.evaluate((el) => document.activeElement === el), 'focus stays in the note');
      await page.locator('.ex__name').click(); // blur
      await waitSynced(page);
      expect((await page.locator('.ex__notes textarea[data-mark="1"]').count()) === 1, 'no re-render after the save');
      r = await refreshNow(page);
      expect(r === 'unchanged', `own note read back is unchanged, got ${r}`);
      expect((await page.locator('.ex__notes textarea[data-mark="1"]').count()) === 1, 'no re-render after a refresh');
      const st = await mockState(page);
      const row = st.db.set_logs.find((s) => s.slot_code === 'A1' && s.set_no === 1);
      expect(row?.note === 'Dirsek ağrısı', `note saved on blur: ${JSON.stringify(row)}`);
    },
  },
];
