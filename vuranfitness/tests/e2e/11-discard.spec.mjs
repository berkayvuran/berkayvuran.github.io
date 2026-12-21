// Discarding a workout: every logged set of (week, workout) is removed and the workout opens again.
// Reached from the exercise overview sheet during a session and from the summary of a finished workout.
import { fresh, expect, text, mockState, confirm, waitSynced } from './helpers.mjs';

async function skipRestIfShown(page) {
  const rest = page.locator('.rest:not([hidden])');
  if (await rest.count()) {
    await rest.locator('.rest__skip').click();
    await page.locator('.rest:not([hidden])').waitFor({ state: 'detached' }).catch(() => {});
  }
}

export const tests = [
  {
    name: 'discard from the overview sheet: sets removed, workout open again, home shows it as open',
    fn: async ({ page, base, shot, project }) => {
      await fresh(page, base, { hash: '#/home', waitFor: '.home' });
      await page.click('.wcard [data-action="start"]');
      await page.waitForSelector('.wo .ex[data-slot="A1"]');
      // The phone opens the exercise list as a sheet; wide screens show it beside the exercise.
      const wide = project === 'desktop';
      const openList = async () => {
        if (wide) return;
        await page.click('.wo__pos');
        await page.locator('.sheet').waitFor();
      };
      const closeList = async () => {
        if (wide) return;
        await page.keyboard.press('Escape');
        await page.locator('.sheet-root').waitFor({ state: 'detached' });
      };
      const discardSel = wide ? '.wo__overview [data-action="discard"]' : '.sheet [data-action="discard"]';
      // No discard before anything is logged.
      await openList();
      expect((await page.locator(discardSel).count()) === 0, 'no discard before a set is logged');
      await closeList();

      await page.click('.set[data-set="1"] .set__check');
      await page.locator('.set[data-set="1"].is-done').waitFor();
      await skipRestIfShown(page);
      await page.click('.set[data-set="2"] .set__check');
      await page.locator('.set[data-set="2"].is-done').waitFor();
      await skipRestIfShown(page);
      await waitSynced(page);
      expect((await mockState(page)).db.set_logs.length === 2, 'two sets in the db');

      await openList();
      await page.locator(discardSel).waitFor();
      await shot('overview-with-discard');
      await page.click(discardSel);
      await page.locator('.sheet--confirm').waitFor();
      expect((await text(page, '.sheet--confirm .sheet__text')).includes('2 set'), 'dialog counts the sets');
      await confirm(page);
      await page.waitForSelector('.home');
      expect((await text(page, '.pill[data-code="A"] .pill__state')) === 'bekliyor', 'A is open again');
      await waitSynced(page);
      const st = await mockState(page);
      expect(st.db.set_logs.length === 0, 'sets removed from the db');
      const w = st.db.workouts.find((x) => x.week_no === 1 && x.workout_code === 'A');
      expect(!w || (!w.started_at && !w.finished_at && !w.skipped), 'workout row reopened');
      // Opening A again starts from scratch (no logged sets, draft dropped).
      await page.click('.wcard [data-action="start"]');
      await page.waitForSelector('.wo .ex[data-slot="A1"]');
      expect((await page.locator('.set.is-done').count()) === 0, 'no set shows as done');
    },
  },
  {
    name: 'discard from the summary of a finished workout',
    fn: async ({ page, base }) => {
      await fresh(page, base, { hash: '#/home', waitFor: '.home' });
      await page.click('.wcard [data-action="start"]');
      await page.waitForSelector('.wo .ex[data-slot="A1"]');
      await page.click('.set[data-set="1"] .set__check');
      await page.locator('.set[data-set="1"].is-done').waitFor();
      await skipRestIfShown(page);
      await page.click('[data-action="finish"]');
      await confirm(page);
      await page.waitForSelector('.summary');
      await page.click('.summary [data-action="discard"]');
      await page.locator('.sheet--confirm').waitFor();
      await confirm(page);
      await page.waitForSelector('.home');
      await waitSynced(page);
      const st = await mockState(page);
      expect(st.db.set_logs.length === 0, 'sets removed');
      const w = st.db.workouts.find((x) => x.week_no === 1 && x.workout_code === 'A');
      expect(!w || (!w.finished_at && !w.started_at), 'finished workout reopened');
      expect((await page.locator('.celebrate').count()) === 0 && (await text(page, '.home__week')) === 'Hafta 1 / 12', 'still week 1');
    },
  },
];
