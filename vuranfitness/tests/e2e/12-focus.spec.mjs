// The focus player: the exercise one step at a time (warm-up, set, rest, done), auto-advance when a rest ends,
// the switch to the full list and back.
import { fresh, expect, text, mockState, waitSynced, confirm, historyWeeks } from './helpers.mjs';
import { FIXTURE_PROGRAM } from '../fixtures/program.fixture.js';

const caption = (page) => text(page, '.player .player__caption-main');

async function waitCaption(page, want, timeout = 5000) {
  await page.waitForFunction((w) => document.querySelector('.player .player__caption-main')?.textContent.trim() === w, want, { timeout });
}

async function waitRest(page) {
  await page.locator('.player-rest:not([hidden])').waitFor();
}

async function skip(page) {
  await page.click('.player-rest:not([hidden]) [data-action="rest-skip"]');
  await page.waitForFunction(() => !document.querySelector('.player-rest'));
}

/** Bitti + Geç through every warm-up of the exercise on screen. */
async function passWarmups(page) {
  while ((await page.locator('.player[data-step^="warm"]').count()) > 0) {
    await page.click('[data-action="step-done"]');
    await waitRest(page);
    await skip(page);
  }
}

/** The fixture with short rests: auto-advance without waiting minutes. */
function quickProgram(warmup = 1) {
  const p = JSON.parse(JSON.stringify(FIXTURE_PROGRAM));
  p.config.restSeconds = { G1: 1, G2: 1, G3: 1, G4: 1, warmup };
  return p;
}

/** The fixture with a long, wrapping dumbbell name and an RPE on the first exercise: the tightest header. */
function longNameProgram() {
  const p = JSON.parse(JSON.stringify(FIXTURE_PROGRAM));
  const a1 = p.config.slots.find((s) => s.code === 'A1');
  a1.exercise = 'Fixture Dumbbell Incline Alpha Long Name';
  a1.options = [a1.exercise, ...a1.options.slice(1)];
  a1.rpe = 8;
  return p;
}

/** Open the i-th exercise (0-based) through the exercise list: inline on wide screens, the sheet on the phone. */
async function openExercise(page, index) {
  const inline = page.locator('.wo__overview .ov-list__btn');
  if ((await inline.count()) && (await inline.first().isVisible())) {
    await inline.nth(index).click();
  } else {
    await page.click('.wo__pos');
    await page.locator('.sheet .ov-list__btn').first().waitFor();
    await page.locator('.sheet .ov-list__btn').nth(index).click();
    await page.locator('.sheet-root').waitFor({ state: 'detached' }).catch(() => {});
  }
}

async function goToSlot(page, slot) {
  const codes = ['A1', 'A2', 'A3', 'A4', 'A5', 'A6'];
  if ((await page.locator(`.player[data-slot="${slot}"]`).count()) === 0) await openExercise(page, codes.indexOf(slot));
  await page.locator(`.player[data-slot="${slot}"]`).waitFor();
}

export const tests = [
  {
    name: 'focus is the default view and opens on the first warm-up',
    fn: async ({ page, base, shot }) => {
      await fresh(page, base, { view: 'focus', hash: '#/workout/A', waitFor: '.wo' });
      await page.evaluate(() => localStorage.removeItem('vf.workoutView'));
      await page.reload();
      await page.locator('.player[data-slot="A1"]').waitFor();
      expect((await caption(page)) === 'Isınma 1 / 3', `first step: ${await caption(page)}`);
      expect((await page.locator('.wo .set').count()) === 0, 'no set list in the player');
      expect((await text(page, '.player__big')).replace(/\s+/g, '') === '30kg×6', `warm-up weight and reps: ${await text(page, '.player__big')}`);
      expect((await page.locator('.player [data-action="step-done"]').count()) === 1, 'one Bitti');
      expect((await text(page, '[data-action="step-done"]')) === 'Bitti', 'Bitti label');
      expect((await page.locator('[data-action="view-list"]').count()) === 1, 'switch to the list');
      expect((await page.locator('.btn--primary:visible').count()) === 1, 'Bitti is the only primary action');
      await shot('focus-warmup');
    },
  },
  {
    name: 'warm-ups, rest, sets: Bitti logs through the list path, Geç moves on',
    fn: async ({ page, base, shot }) => {
      await fresh(page, base, { view: 'focus', hash: '#/workout/A', waitFor: '.player[data-slot="A1"]' });
      await page.click('[data-action="step-done"]');
      await waitRest(page);
      expect(await page.locator('[data-action="rest-skip"]').isDisabled(), 'Geç ignores a double tap right after Bitti');
      const clock = await text(page, '.player-rest__clock');
      expect(/^0:(3\d|40)$/.test(clock), `warm-up rest from 0:40, got ${clock}`);
      expect((await text(page, '.player-rest__next-text')) === 'Isınma 2 · 35 kg × 4', `next: ${await text(page, '.player-rest__next-text')}`);
      expect((await page.locator('.wo__dock .rest:not([hidden])').count()) === 0, 'no second clock in the dock');
      expect((await page.locator('.player [data-action="step-done"]').count()) === 0, 'no Bitti while resting');
      await shot('focus-rest');
      await skip(page);
      await waitCaption(page, 'Isınma 2 / 3');
      await page.click('[data-action="step-done"]');
      await waitRest(page);
      await skip(page);
      await waitCaption(page, 'Isınma 3 / 3');
      await page.click('[data-action="step-done"]');
      await waitRest(page);
      expect((await text(page, '.player-rest__next-text')) === 'Set 1 · 50 kg × 5', `next after warm-ups: ${await text(page, '.player-rest__next-text')}`);
      await skip(page);

      await waitCaption(page, 'Set 1 / 4');
      expect((await text(page, '.player__target')) === 'hedef 5', 'target');
      expect((await text(page, '.player__reps .stepper__num')) === '5', 'default reps 5');
      expect((await text(page, '.player .ex__weight .stepper__num')) === '50', 'working weight 50');
      await shot('focus-set');
      await page.click('.player__reps .stepper__btn--plus');
      await page.click('[data-action="step-done"]');
      await waitRest(page);
      await page.locator('.toast[data-toast-id="set-saved"]').waitFor();
      expect((await text(page, '.toast[data-toast-id="set-saved"] .toast__msg')) === 'Set 1 kaydedildi', 'undo toast');
      expect((await text(page, '.player-rest__next-text')) === 'Set 2 · 50 kg × 5', `next set: ${await text(page, '.player-rest__next-text')}`);
      await waitSynced(page);
      const st = await mockState(page);
      const row = st.db.set_logs.find((s) => s.slot_code === 'A1' && s.set_no === 1);
      expect(row && row.reps === 6 && Number(row.weight_kg) === 50, `set 1 saved: ${JSON.stringify(row)}`);
      expect(st.db.workouts.some((w) => w.workout_code === 'A' && w.started_at), 'the first set started the workout');
      await skip(page);
      await waitCaption(page, 'Set 2 / 4');
      expect((await page.locator('.player__dot.is-done').count()) === 4, 'three warm-ups and one set marked done');
    },
  },
  {
    name: 'auto-advance: the next step and the next exercise come by themselves when the rest ends',
    fn: async ({ page, base }) => {
      await fresh(page, base, { view: 'focus', program: quickProgram(), hash: '#/workout/A', waitFor: '.player[data-slot="A1"]' });
      for (const next of ['Isınma 2 / 3', 'Isınma 3 / 3', 'Set 1 / 4', 'Set 2 / 4', 'Set 3 / 4', 'Set 4 / 4']) {
        await page.click('[data-action="step-done"]');
        await waitRest(page);
        await waitCaption(page, next, 4000);
      }
      await page.click('[data-action="step-done"]');
      await waitRest(page);
      // The last set's rest ends: the next exercise opens on its first warm-up.
      await page.locator('.player[data-slot="A2"]').waitFor({ timeout: 4000 });
      await waitCaption(page, 'Isınma 1 / 2');
      expect((await text(page, '.wo__pos-text')) === '2 / 6', 'position 2 / 6');
      await waitSynced(page);
      const st = await mockState(page);
      expect(st.db.set_logs.filter((s) => s.slot_code === 'A1').length === 4, 'four A1 sets');

      await goToSlot(page, 'A6');
      for (const next of ['Set 2 / 3', 'Set 3 / 3']) {
        await page.click('[data-action="step-done"]');
        await waitRest(page);
        await waitCaption(page, next, 4000);
      }
      await page.click('[data-action="step-done"]');
      await waitRest(page);
      // A2 to A5 are still open: the end of the last exercise leads back to the first of them, not to finishing.
      await page.locator('.player[data-slot="A2"]').waitFor({ timeout: 4000 });
      await openExercise(page, 5);
      await page.locator('.player[data-slot="A6"][data-step="done"]').waitFor();
      expect((await text(page, '.player__done-title')) === 'Fixture Foxtrot bitti', 'done title');
      expect((await text(page, '.player__done-sets')) === '8 / 8 / 8 @ 15 kg', `sets line: ${await text(page, '.player__done-sets')}`);
      expect((await page.locator('.player .next .next__kg').count()) === 1, 'next-week line');
      expect((await text(page, '[data-action="step-next"]')).includes('Fixture Bravo'), 'the way on is the open exercise');
      await page.click('[data-action="finish"]');
      await page.locator('.sheet--confirm').waitFor();
      await confirm(page);
      await page.waitForSelector('.summary');
    },
  },
  {
    name: 'a rest ended elsewhere or in the list never moves the screen; undo during the last rest stays put',
    fn: async ({ page, base }) => {
      await fresh(page, base, { view: 'focus', hash: '#/workout/A', waitFor: '.player[data-slot="A1"]' });
      await goToSlot(page, 'A3');
      for (const n of [1, 2]) {
        await page.click('[data-action="step-done"]');
        await waitRest(page);
        await skip(page);
        await waitCaption(page, `Set ${n + 1} / 3`);
      }
      await page.click('[data-action="step-done"]');
      await waitRest(page);
      // Geri al on the toast during the last set's rest: the rest stops, the set comes back, no jump to A4.
      await page.click('.toast[data-toast-id="set-saved"] .toast__action');
      await waitCaption(page, 'Set 3 / 3');
      await page.waitForTimeout(150);
      expect((await page.locator('.player[data-slot="A3"]').count()) === 1, 'still on A3 after undo');
      await waitSynced(page);
      let st = await mockState(page);
      expect(st.db.set_logs.filter((s) => s.slot_code === 'A3').length === 2, 'set 3 taken back');

      // Log set 3 again, then move to the next exercise while the rest runs: its end does not pull the screen.
      await page.click('[data-action="step-done"]');
      await waitRest(page);
      await openExercise(page, 3);
      await page.locator('.player[data-slot="A4"]').waitFor();
      // The chip back to A3: in the rail on the phone, under the exercise list on the desktop.
      const chip = page.locator('.wo [data-rest="chip"]:not([hidden]):visible');
      await chip.waitFor();
      await chip.click();
      await page.locator('.player[data-slot="A3"] .player-rest:not([hidden])').waitFor();
      await openExercise(page, 3);
      await page.locator('.player[data-slot="A4"]').waitFor();
      await page.evaluate(async () => (await import('/vuranfitness/app/components/rest-timer.js')).skipRest());
      await page.waitForTimeout(300);
      expect((await page.locator('.player[data-slot="A4"]').count()) === 1, 'the end of A3\'s rest leaves A4 on screen');
      st = await mockState(page);
      expect(st.db.set_logs.filter((s) => s.slot_code === 'A3').length === 3, 'set 3 logged again');
    },
  },
  {
    name: 'the switch to the list and back keeps the logged sets; the set markers open the list',
    fn: async ({ page, base }) => {
      await fresh(page, base, { view: 'focus', hash: '#/workout/A', waitFor: '.player[data-slot="A1"]' });
      await passWarmups(page);
      await waitCaption(page, 'Set 1 / 4');
      await page.click('[data-action="step-done"]');
      await waitRest(page);
      await skip(page);
      await waitCaption(page, 'Set 2 / 4');
      await page.click('[data-action="view-list"]');
      await page.locator('.ex[data-slot="A1"] .set[data-set="1"].is-done').waitFor();
      expect((await page.locator('.player').count()) === 0, 'list replaces the player');
      expect((await page.evaluate(() => localStorage.getItem('vf.workoutView'))) === 'list', 'list remembered');
      expect((await page.locator('.chip--warm.is-done').count()) === 3, 'warm-ups done in the list too');
      await page.click('[data-action="view-focus"]');
      await waitCaption(page, 'Set 2 / 4');
      expect((await page.evaluate(() => localStorage.getItem('vf.workoutView'))) === 'focus', 'focus remembered');
      await page.click('[data-action="rail-sets"]');
      await page.locator('.ex[data-slot="A1"] .set[data-set="1"].is-done').waitFor();
      await page.reload();
      await page.locator('.ex[data-slot="A1"]').waitFor();
      expect((await page.locator('.set.is-done').count()) === 1, 'one logged set after reload');
    },
  },
  {
    name: 'a bodyweight exercise step has reps only',
    fn: async ({ page, base, shot }) => {
      await fresh(page, base, { view: 'focus', hash: '#/workout/A', waitFor: '.player[data-slot="A1"]' });
      await goToSlot(page, 'A5');
      await waitCaption(page, 'Set 1 / 3');
      expect((await page.locator('.player .ex__weight').count()) === 0, 'no weight block');
      expect((await page.locator('.player .stepper').count()) === 1, 'one stepper (reps)');
      expect((await text(page, '.player__reps .stepper__num')) === '10', 'max defaults to 10');
      await shot('focus-bodyweight');
      await page.click('[data-action="step-done"]');
      await waitRest(page);
      await waitSynced(page);
      const st = await mockState(page);
      const row = st.db.set_logs.find((s) => s.slot_code === 'A5');
      expect(row && row.weight_kg === null && row.reps === 10, `bodyweight set: ${JSON.stringify(row)}`);
    },
  },
  {
    name: 'typing a note while resting: the rest end waits until the field is left',
    fn: async ({ page, base }) => {
      await fresh(page, base, { view: 'focus', program: quickProgram(3), hash: '#/workout/A', waitFor: '.player[data-slot="A1"]' });
      await page.click('[data-action="step-done"]');
      await waitRest(page);
      await page.click('.player .ex__notes-sum');
      const note = page.locator('.player .ex__notes textarea');
      await note.click();
      await note.evaluate((el) => { el.dataset.mark = '1'; });
      await page.keyboard.type('Sol omuz');
      await page.waitForFunction(() => !document.querySelector('.player-rest:not([hidden])'), null, { timeout: 5000 });
      await page.waitForTimeout(300);
      expect((await page.locator('.player .ex__notes textarea[data-mark="1"]').count()) === 1, 'same note field after the rest ended');
      expect(await note.evaluate((el) => document.activeElement === el), 'focus stays in the note');
      await page.keyboard.type(' biraz');
      await page.locator('.player .ex__name').click(); // leave the field
      await waitCaption(page, 'Isınma 2 / 3');
      expect((await page.locator('.player .ex__notes textarea').inputValue()) === 'Sol omuz biraz', 'the typed note is kept');
    },
  },
  {
    name: 'mini at 375x629: Bitti, the clock and the done step fit above the bottom bar with a long name; tap targets 44 px',
    projects: ['mini'],
    fn: async ({ page, base }) => {
      await page.setViewportSize({ width: 375, height: 629 });
      await fresh(page, base, { view: 'focus', program: longNameProgram(), history: historyWeeks(2), hash: '#/workout/A', waitFor: '.player[data-slot="A1"]' });
      expect((await page.locator('.player .ex__last').count()) === 1, 'last week line shown');
      // The player has no bottom bar: a control fits when it is inside the viewport.
      const fits = (sel) => page.evaluate((s) => {
        const el = document.querySelector(s);
        if (!el) return `missing ${s}`;
        const r = el.getBoundingClientRect();
        return r.top >= 0 && r.bottom <= window.innerHeight ? '' : `${s} ${Math.round(r.top)}..${Math.round(r.bottom)} vs viewport ${window.innerHeight}`;
      }, sel);
      expect((await page.locator('.wo__nav').count()) === 0, 'no Önceki / Sonraki bar in the player');
      const small = () => page.evaluate(() => [...document.querySelectorAll('.wo button, .wo a[href], .wo summary')]
        .filter((el) => { const r = el.getBoundingClientRect(); return r.width && r.height && !el.closest('[hidden]') && getComputedStyle(el).display !== 'none' && r.height < 43.5; })
        .map((el) => `${el.className} ${Math.round(el.getBoundingClientRect().height)}`));
      const problems = [await fits('[data-action="step-done"]'), ...(await small())];
      await passWarmups(page);
      await waitCaption(page, 'Set 1 / 4');
      expect((await page.locator('.player .ex__note').count()) === 1, 'dumbbell note shown');
      problems.push(await fits('[data-action="step-done"]'), ...(await small()));
      await page.click('[data-action="step-done"]');
      await waitRest(page);
      problems.push(await fits('.player-rest__clock'), await fits('[data-action="rest-skip"]'), ...(await small()));

      // Another exercise while A1 rests: the chip back sits in the rail, not over "Bitti".
      await openExercise(page, 1);
      await page.locator('.player[data-slot="A2"]').waitFor();
      await page.locator('.player__rail .rest-chip--rail:not([hidden])').waitFor();
      expect(!(await page.locator('.wo__dock .rest-chip').isVisible()), 'no docked chip in focus mode');
      problems.push(await fits('[data-action="step-done"]'), ...(await small()));
      await page.click('.player__rail .rest-chip--rail');
      await page.locator('.player[data-slot="A1"] .player-rest:not([hidden])').waitFor();
      await skip(page);
      for (const n of [2, 3, 4]) {
        await waitCaption(page, `Set ${n} / 4`);
        await page.click('[data-action="step-done"]');
        await waitRest(page);
        await skip(page);
      }
      await page.locator('.player[data-slot="A2"]').waitFor();
      await openExercise(page, 0);
      await page.locator('.player[data-slot="A1"][data-step="done"]').waitFor();
      problems.push(await fits('[data-action="step-next"]'), ...(await small()));
      const bad = problems.filter(Boolean);
      expect(bad.length === 0, `\n  ${bad.join('\n  ')}`);
    },
  },
  {
    name: 'a busy machine: the exercise left behind comes back, "Antrenmanı bitir" only when nothing is open',
    fn: async ({ page, base }) => {
      await fresh(page, base, { view: 'focus', program: quickProgram(), hash: '#/workout/A', waitFor: '.player[data-slot="A1"]' });
      // Everything but A2 and A6 is done already; he is on A6, the last one.
      await page.evaluate(async (mock) => {
        const m = await import(mock);
        const p = m.__mock.state().db.programs[0];
        const n = { A1: 4, A3: 3, A4: 3, A5: 3 };
        await m.sets.upsert(Object.entries(n).flatMap(([slot, c]) => Array.from({ length: c }, (_, i) => ({ program_id: p.id, week_no: 1, workout_code: 'A', slot_code: slot, set_no: i + 1, weight_kg: slot === 'A5' ? null : 40, reps: 10 }))));
      }, '/vuranfitness/app/data-mock.js');
      await waitSynced(page);
      await page.reload();
      await page.waitForSelector('.player');
      await openExercise(page, 5);
      await page.locator('.player[data-slot="A6"]').waitFor();
      for (const n of [1, 2, 3]) {
        await waitCaption(page, `Set ${n} / 3`);
        await page.click('[data-action="step-done"]');
        await waitRest(page);
        if (n === 3) expect((await text(page, '.player-rest [data-rest-next]')) === 'Fixture Bravo', 'the rest names the skipped exercise');
        await skip(page);
      }
      await page.locator('.player[data-slot="A2"]').waitFor();
      // Its done step elsewhere offers the open one too, and finishing only once nothing is left.
      await openExercise(page, 5);
      await page.locator('.player[data-slot="A6"][data-step="done"]').waitFor();
      expect((await page.locator('[data-action="step-finish"]').count()) === 0, 'no finish while A2 is open');
      expect((await text(page, '[data-action="step-next"]')).includes('Fixture Bravo'), 'the done step leads to A2');
      await page.click('[data-action="step-next"]');
      await page.locator('.player[data-slot="A2"]').waitFor();
      await passWarmups(page);
      while ((await page.locator('.player[data-slot="A2"][data-step^="set"]').count()) > 0) {
        await page.click('[data-action="step-done"]');
        await waitRest(page);
        await skip(page);
      }
      await page.locator('.player[data-step="done"] [data-action="step-finish"]').waitFor();
    },
  },
  {
    name: 'iOS closes the app between sets: started again it is back on the same exercise, warm-ups, weight and rest kept',
    fn: async ({ page, context, base }) => {
      await fresh(page, base, { view: 'focus', hash: '#/workout/A', waitFor: '.player[data-slot="A1"]' });
      await page.click('[data-action="edit-weight"]');
      await page.click('.player .ex__weight .stepper__btn--plus');
      await page.waitForFunction(() => document.querySelector('.player__big-num')?.textContent === '32,5');
      await page.click('[data-action="step-done"]');
      await waitRest(page);
      // A killed app loses sessionStorage (the mock keeps its sign-in there: hand it over) and starts without a hash.
      const session = await page.evaluate(() => sessionStorage.getItem('vf.mock.session'));
      await page.close();
      const again = await context.newPage();
      await again.addInitScript((s) => sessionStorage.setItem('vf.mock.session', s), session);
      await again.goto(`${base}/vuranfitness/?mock=1`);
      await again.locator('.player[data-slot="A1"] .player-rest:not([hidden])').waitFor();
      expect((await text(again, '.player-rest [data-rest-next]')).startsWith('Isınma 2 · 37,5 kg'), 'the rest goes on, at the raised weight');
      await skip(again);
      await waitCaption(again, 'Isınma 2 / 3');
      // Two hours later it is a normal start.
      await again.evaluate(() => {
        const all = JSON.parse(localStorage.getItem('vf.workout.draft'));
        for (const d of Object.values(all)) d.at -= 3 * 3600 * 1000;
        localStorage.setItem('vf.workout.draft', JSON.stringify(all));
      });
      const later = await context.newPage();
      await later.addInitScript((s) => sessionStorage.setItem('vf.mock.session', s), session);
      await later.goto(`${base}/vuranfitness/?mock=1`);
      await later.locator('.home').waitFor();
    },
  },
  {
    name: 'the sound is unlocked by a touch (a gesture only on release), so the end of a rest can beep',
    projects: ['mini'],
    fn: async ({ page, base }) => {
      await page.addInitScript(() => {
        const node = () => ({ connect: (x) => x, start() {}, stop() {}, gain: { setValueAtTime() {}, linearRampToValueAtTime() {} }, frequency: {} });
        window.__beeps = 0;
        class Ctx {
          constructor() { this.state = 'suspended'; this.currentTime = 0; window.__ctx = this; }
          async resume() { if (['pointerup', 'touchend', 'click', 'keydown'].includes(window.event?.type)) this.state = 'running'; else await new Promise(() => {}); }
          createBuffer() { return {}; }
          createBufferSource() { return node(); }
          createGain() { return node(); }
          createOscillator() { window.__beeps += 1; return node(); }
        }
        window.AudioContext = Ctx;
        window.webkitAudioContext = Ctx;
      });
      await fresh(page, base, { view: 'focus', program: quickProgram(), hash: '#/workout/A', waitFor: '.player[data-slot="A1"]' });
      await page.tap('[data-action="step-done"]');
      await page.waitForFunction(() => window.__ctx?.state === 'running');
      await waitCaption(page, 'Isınma 2 / 3');
      expect((await page.evaluate(() => window.__beeps)) >= 2, 'the end of the rest beeped');
    },
  },
  {
    name: 'warm-up step: "Değiştir" opens the working-weight stepper and the warm-up weights follow',
    fn: async ({ page, base }) => {
      await fresh(page, base, { hash: '#/home', waitFor: '.home', view: 'focus' });
      await page.click('.wcard [data-action="start"]');
      await page.locator('.player[data-slot="A1"]').waitFor();
      await waitCaption(page, 'Isınma 1 / 3');
      expect((await text(page, '.player__big-num')) === '30', 'warm-up 1 is 60 % of 50 kg');
      expect((await page.locator('.player .ex__weight .stepper').count()) === 0, 'no weight stepper before Değiştir');
      await page.click('[data-action="edit-weight"]');
      await page.locator('.player .ex__weight .stepper').waitFor();
      await page.click('.player .ex__weight .stepper__btn--plus');
      await page.waitForFunction(() => document.querySelector('.player__big-num')?.textContent === '32,5');
      expect((await text(page, '.player .ex__weight .stepper__num')) === '52,5', 'working weight raised one step');
      // The change sticks: the set step later logs at the new weight.
      await passWarmups(page);
      await waitCaption(page, 'Set 1 / 4');
      await page.click('[data-action="step-done"]');
      await waitRest(page);
      await waitSynced(page);
      const row = (await mockState(page)).db.set_logs.find((r) => r.slot_code === 'A1' && r.set_no === 1);
      expect(row && Number(row.weight_kg) === 52.5, 'set 1 logged at 52,5 kg');
    },
  },
];
