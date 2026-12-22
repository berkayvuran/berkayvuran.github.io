// What goes wrong in a real gym: a finger still down when the screen changes, a double tap, a note, another device,
// a look at another workout, an exercise without a weight.
import { fresh, expect, text, mockState, waitSynced, programWithoutWeight, refreshNow, MOCK } from './helpers.mjs';

const start = (page, base, o = {}) => fresh(page, base, { view: 'focus', hash: '#/workout/A', waitFor: '.player[data-slot="A1"]', ...o });
const settled = (page) => page.waitForFunction(() => !document.querySelector('.is-settling'));
const rows = async (page) => (await mockState(page)).db.set_logs;
const rest = (page) => page.locator('.player-rest:not([hidden])').waitFor();
const skip = async (page) => { await page.click('.player-rest:not([hidden]) [data-action="rest-skip"]'); await page.waitForFunction(() => !document.querySelector('.player-rest')); };
const warmups = async (page) => { while (await page.locator('.player[data-step^="warm"]').count()) { await page.click('[data-action="step-done"]'); await rest(page); await skip(page); } };

/** The i-th exercise of the workout: beside the exercise on wide screens, the sheet on the phone. */
async function listItem(page, i) {
  const inline = page.locator('.wo__overview .ov-list__btn');
  if (await inline.first().isVisible()) return inline.nth(i);
  await page.click('.wo__pos');
  await page.locator('.sheet .ov-list__btn').first().waitFor();
  return page.locator('.sheet .ov-list__btn').nth(i);
}

export const tests = [
  {
    name: 'after typing a weight, one slow click on + is one step, and one click on "Bitti" saves what is shown',
    projects: ['desktop'],
    fn: async ({ page, base }) => {
      await start(page, base);
      await (await listItem(page, 2)).click(); // A3: no warm-ups
      await page.locator('.player[data-slot="A3"][data-step="set-1"]').waitFor();
      await settled(page);
      await page.click('.player .ex__weight .stepper__value');
      await page.fill('.player .ex__weight .stepper__input', '40');
      const box = await page.locator('.player__reps .stepper__btn--plus').boundingBox();
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      await page.waitForTimeout(120);
      await page.mouse.up();
      await page.waitForTimeout(1200); // a runaway hold would count on meanwhile
      const shown = Number(await text(page, '.player__reps .stepper__num'));
      expect(shown === 11, `one step: ${shown}`);
      await page.click('.player .ex__weight .stepper__value');
      await page.fill('.player .ex__weight .stepper__input', '42,5');
      await page.click('[data-action="step-done"]');
      await rest(page);
      await waitSynced(page);
      const [row] = await rows(page);
      expect(Number(row.weight_kg) === 42.5 && row.reps === 11, `saved ${row.weight_kg} x ${row.reps}`);
    },
  },
  {
    name: 'a refresh that arrives while + is held waits for the release; saved equals shown',
    projects: ['desktop'],
    fn: async ({ page, base }) => {
      await start(page, base);
      await (await listItem(page, 2)).click();
      await page.locator('.player[data-slot="A3"][data-step="set-1"]').waitFor();
      await settled(page);
      const box = await page.locator('.player .ex__weight .stepper__btn--plus').boundingBox();
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      await page.evaluate(async (m) => {
        const mock = await import(m);
        const store = await import('/vuranfitness/app/store.js');
        const p = mock.__mock.state().db.programs[0];
        store.set({ workouts: [...store.get().workouts, { program_id: p.id, week_no: 1, workout_code: 'C', started_at: 'x', finished_at: null, skipped: false, notes: null }] });
      }, MOCK);
      await page.waitForTimeout(900);
      await page.mouse.up();
      await page.waitForTimeout(500);
      const shown = await text(page, '.player .ex__weight .stepper__num');
      await page.waitForTimeout(700);
      expect((await text(page, '.player .ex__weight .stepper__num')) === shown && shown !== '37,5', `the hold went on and stopped at the release: ${shown}`);
      await page.click('[data-action="step-done"]');
      await rest(page);
      await waitSynced(page);
      expect(Number((await rows(page))[0].weight_kg) === Number(shown.replace(',', '.')), 'saved equals shown');
    },
  },
  {
    name: 'a touch that turns into a scroll, or the app going to the background, never leaves the screen stale',
    fn: async ({ page, base }) => {
      await fresh(page, base, { waitFor: '.home' });
      const state = () => text(page, '.pill[data-code="C"] .pill__state');
      const change = (finished) => page.evaluate(async (f) => {
        const store = await import('/vuranfitness/app/store.js');
        const row = { program_id: store.get().program.id, week_no: 1, workout_code: 'C', started_at: '2026-10-01T08:00:00Z', finished_at: f ? '2026-10-01T09:00:00Z' : null, skipped: false, notes: null };
        store.set({ workouts: [...store.get().workouts.filter((w) => w.workout_code !== 'C'), row] });
      }, finished);
      const fire = (type) => page.evaluate((t) => (t === 'visibilitychange' ? document : document.body).dispatchEvent(
        t === 'visibilitychange' ? new Event(t) : new PointerEvent(t, { bubbles: true, pointerType: 'touch', pointerId: 7 })), type);
      for (const [end, finished] of [['pointercancel', false], ['visibilitychange', true]]) {
        const before = await state();
        await fire('pointerdown');
        await change(finished);
        await page.waitForTimeout(250);
        expect((await state()) === before, `${end}: nothing is replaced under the finger`);
        await fire(end);
        await page.waitForTimeout(250);
        expect((await state()) !== before, `${end}: the change shows at once (${before})`);
      }
    },
  },
  {
    name: 'a double tap on an exercise in the list never logs a set',
    fn: async ({ page, base }) => {
      await start(page, base);
      const item = await listItem(page, 5);
      const box = await item.boundingBox();
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      await page.locator('.player[data-slot="A6"]').waitFor();
      const done = await page.locator('[data-action="step-done"]').boundingBox();
      for (const gap of [0, 150, 150]) {
        await page.waitForTimeout(gap);
        await page.mouse.click(done.x + done.width / 2, done.y + done.height / 2);
      }
      await page.waitForTimeout(300);
      expect((await rows(page)).length === 0, 'nothing logged');
      await settled(page);
      await page.click('[data-action="step-done"]');
      await rest(page);
    },
  },
  {
    name: 'a note outlives the undo of its set; another workout does not wipe the draft',
    fn: async ({ page, base }) => {
      await start(page, base);
      await page.click('[data-action="edit-weight"]');
      await page.click('.player .ex__weight .stepper__btn--plus');
      await page.waitForFunction(() => document.querySelector('.player__big-num')?.textContent === '32,5');
      await page.click('[data-action="step-done"]');
      await rest(page);
      await skip(page);
      await page.click('.player .ex__notes-sum');
      await page.fill('.player textarea', 'Bar 5 numara');
      await page.locator('.player .ex__name').click();
      await page.evaluate(() => { location.hash = '#/workout/B'; });
      await page.locator('.player[data-slot="B1"]').waitFor();
      await page.evaluate(() => { location.hash = '#/workout/A'; });
      await page.locator('.player[data-slot="A1"][data-step="warm-2"]').waitFor();
      expect((await text(page, '.player__sub-btn')).startsWith('Çalışma kilosu 52,5 kg'), 'weight kept');
      expect((await page.inputValue('.player textarea')) === 'Bar 5 numara', 'note kept');
      await warmups(page);
      await page.click('[data-action="step-done"]');
      await rest(page);
      await waitSynced(page);
      expect((await rows(page))[0].note === 'Bar 5 numara', 'note saved with the first set');
      await page.click('.toast__action');
      await page.locator('.player[data-step="set-1"]').waitFor();
      expect((await page.inputValue('.player textarea')) === 'Bar 5 numara', 'note back in the field after the undo');
      await page.click('[data-action="step-done"]');
      await rest(page);
      await waitSynced(page);
      expect((await rows(page))[0].note === 'Bar 5 numara', 'and saved again');
    },
  },
  {
    name: 'a set corrected elsewhere shows its new value in the list; deleting the only set reopens the workout',
    fn: async ({ page, base }) => {
      await start(page, base, { view: 'list', waitFor: '.ex .set' });
      await page.click('.set[data-set="1"] .set__check');
      await page.locator('.set[data-set="1"].is-done').waitFor();
      await waitSynced(page);
      await page.evaluate(async (m) => {
        const mock = await import(m);
        const row = mock.__mock.state().db.set_logs[0];
        await mock.sets.upsert([{ program_id: row.program_id, week_no: 1, workout_code: 'A', slot_code: 'A1', set_no: 1, weight_kg: row.weight_kg, reps: 8 }]);
      }, MOCK);
      await waitSynced(page);
      await refreshNow(page);
      await page.waitForFunction(() => document.querySelector('.set[data-set="1"] .set__result')?.textContent.startsWith('8 tekrar'));
      await page.click('.set[data-set="1"] .set__summary');
      await page.click('[data-action="remove-set"]');
      await page.locator('.set[data-set="1"]:not(.is-done)').waitFor();
      await page.evaluate(() => { location.hash = '#/home'; });
      await page.waitForSelector('.home');
      expect((await page.locator('.banner').count()) === 0, 'no workout under way');
      expect((await text(page, '.pill[data-code="A"] .pill__state')).startsWith('bekliyor'), 'A waits');
    },
  },
  {
    name: 'an exercise without a weight asks for it on its own step, then warms up at that weight',
    fn: async ({ page, base }) => {
      await start(page, base, { program: programWithoutWeight('A1'), hash: '#/home', waitFor: '.setup' });
      await page.click('.setup [data-action="setup-start"], .setup .btn--primary');
      const sure = page.locator('.sheet .btn--primary');
      if (await sure.waitFor({ timeout: 1500 }).then(() => true, () => false)) await sure.click();
      await page.waitForSelector('.home');
      await page.evaluate(() => { location.hash = '#/workout/A'; });
      await page.locator('.player[data-step="weight"]').waitFor();
      await page.click('[data-action="step-weight"]');
      expect(await page.evaluate(() => document.activeElement?.matches('.ex__weight .stepper__input')), 'still empty: the weight is ready to type');
      expect((await page.locator('.toast').count()) === 0, 'and no message covers the exercise');
      await page.keyboard.press('Escape');
      for (let i = 0; i < 3; i++) await page.click('.player .ex__weight .stepper__btn--plus');
      await page.waitForFunction(() => document.querySelector('.player .ex__weight .stepper__num')?.textContent === '7,5');
      expect((await page.locator('.player[data-step="weight"]').count()) === 1, 'the step stays while he sets it');
      await page.click('.player .ex__weight .stepper__value');
      await page.fill('.player .ex__weight .stepper__input', '50');
      await page.click('[data-action="step-weight"]');
      await page.locator('.player[data-step="warm-1"]').waitFor();
      expect((await text(page, '.player__big-num')) === '30', 'warm-up 1 at 60 %');
      await warmups(page);
      await page.click('[data-action="step-done"]');
      await rest(page);
      await waitSynced(page);
      expect(Number((await rows(page))[0].weight_kg) === 50, 'logged at 50 kg');
    },
  },
  {
    name: 'finishing says which notes are not kept, and in the rest week nothing about next week',
    fn: async ({ page, base }) => {
      await start(page, base);
      await (await listItem(page, 2)).click();
      await page.locator('.player[data-slot="A3"]').waitFor();
      await page.click('[data-action="step-done"]');
      await rest(page);
      await (await listItem(page, 1)).click();
      await page.locator('.player[data-slot="A2"]').waitFor();
      await page.click('.player .ex__notes-sum');
      await page.fill('.player textarea', 'Makine doluydu');
      await page.locator('.player .ex__name').click();
      await page.click('[data-action="finish"]');
      expect((await text(page, '.sheet__text')).includes('notu kaydedilmez: Fixture Bravo'), 'the note is named');
      const workouts = [];
      for (let w = 1; w <= 12; w++) for (const c of ['A', 'B', 'C']) workouts.push({ week_no: w, workout_code: c, started_at: '2026-10-01T08:00:00Z', finished_at: '2026-10-01T09:00:00Z', skipped: false });
      await fresh(page, base, { view: 'focus', history: { workouts, sets: [] }, hash: '#/workout/R1', waitFor: '.player' });
      await page.click('[data-action="step-done"]');
      await rest(page);
      await page.click('[data-action="finish"]');
      const body = await text(page, '.sheet__text');
      expect(!body.includes('gelecek hafta') && !body.includes('taşınır'), `rest week: ${body}`);
    },
  },
];
