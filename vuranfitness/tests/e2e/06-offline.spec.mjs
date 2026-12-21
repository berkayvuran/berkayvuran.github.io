import { fresh, expect, mockState, waitSynced } from './helpers.mjs';

export const tests = [
  {
    name: 'offline: a set logs while offline, the chip shows it pending, it syncs once back online without duplicates',
    fn: async ({ page, context, base, shot }) => {
      await fresh(page, base, { hash: '#/workout/A', waitFor: '.wo .ex[data-slot="A1"]' });
      await waitSynced(page); // the workout start
      await context.setOffline(true);
      await page.waitForFunction(() => navigator.onLine === false);
      await page.click('.set[data-set="1"] .set__check');
      await page.locator('.set[data-set="1"].is-done').waitFor();
      const chip = page.locator('.wo__bar [data-sync]');
      await page.waitForFunction(() => document.querySelector('.wo__bar [data-sync]')?.dataset.state === 'offline');
      expect((await chip.getAttribute('data-pending')) !== '0', 'pending count shown');
      expect((await chip.getAttribute('aria-label')).includes('bekleyen'), `label says pending: ${await chip.getAttribute('aria-label')}`);
      await page.click('.rest:not([hidden]) .rest__skip');
      // Logging keeps working offline.
      await page.click('.set[data-set="2"] .set__check');
      await page.locator('.set[data-set="2"].is-done').waitFor();
      await page.click('.rest:not([hidden]) .rest__skip');
      await shot('offline-pending');
      let st = await mockState(page);
      expect(!st.db.set_logs.some((s) => s.slot_code === 'A1'), 'nothing reached the server while offline');

      await context.setOffline(false);
      await waitSynced(page);
      await page.waitForFunction(() => document.querySelector('.wo__bar [data-sync]')?.dataset.state === 'online');
      st = await mockState(page);
      const rows = st.db.set_logs.filter((s) => s.slot_code === 'A1');
      expect(rows.length === 2, `two sets on the server, got ${rows.length}`);

      await page.reload();
      await page.waitForSelector('.wo .ex[data-slot="A1"]');
      expect((await page.locator('.set.is-done').count()) === 2, 'two logged sets after reload');
      st = await mockState(page);
      expect(st.db.set_logs.filter((s) => s.slot_code === 'A1' && s.set_no === 1).length === 1, 'set 1 exactly once');
    },
  },
  {
    name: 'a set queued offline survives a reload and syncs exactly once',
    projects: ['desktop'],
    fn: async ({ page, context, base }) => {
      await fresh(page, base, { hash: '#/workout/A', waitFor: '.wo .ex[data-slot="A1"]' });
      await waitSynced(page);
      await context.setOffline(true);
      await page.waitForFunction(() => navigator.onLine === false);
      await page.click('.set[data-set="1"] .set__check');
      await page.locator('.set[data-set="1"].is-done').waitFor();
      // Mock mode runs without the service worker, so the page itself needs the network to reload.
      await context.setOffline(false);
      await page.reload();
      await page.waitForSelector('.wo .ex[data-slot="A1"]');
      expect((await page.locator('.set[data-set="1"].is-done').count()) === 1, 'queued set shown after reload');
      await waitSynced(page);
      const st = await mockState(page);
      expect(st.db.set_logs.filter((s) => s.slot_code === 'A1').length === 1, 'synced once');
    },
  },
];
