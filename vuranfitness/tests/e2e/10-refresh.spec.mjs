import { fresh, expect, text, MOCK } from './helpers.mjs';

/** Write rows straight into the mock server, as another device would (this tab's store does not see them). */
function otherDevice(page, partial) {
  return page.evaluate(async ({ mock, partial }) => {
    (await import(mock)).__mock.seedHistory(partial);
  }, { mock: MOCK, partial });
}

export const tests = [
  {
    name: 'refresh: a set written on another device shows when the tab becomes visible, an override when back online',
    fn: async ({ page, base, shot }) => {
      await fresh(page, base, { hash: '#/home', waitFor: '.home' });
      expect((await page.locator('.banner').count()) === 0, 'no active workout yet');

      await otherDevice(page, { sets: [{ week_no: 1, workout_code: 'A', slot_code: 'A1', set_no: 1, weight_kg: 50, reps: 5, logged_at: '2026-12-20T08:00:00Z' }] });
      await page.evaluate(() => {
        Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
        document.dispatchEvent(new Event('visibilitychange'));
      });
      await page.waitForSelector('.banner');
      expect((await text(page, '.banner__text')).startsWith('Antrenman A sürüyor'), 'the other device started A');
      expect((await page.locator('.pill[data-code="A"]').getAttribute('data-state')) === 'active', 'pill A active');
      await shot('refreshed-visible');

      // Back online (throttled: at most one read per 5 s, the trailing one still runs).
      await otherDevice(page, { overrides: [{ week_no: 1, slot_code: 'A2', weight_kg: 77.5 }] });
      await page.evaluate(() => window.dispatchEvent(new Event('online')));
      await page.waitForFunction(() => document.querySelector('[data-planned="A2"]')?.textContent.trim() === '77,5 kg', null, { timeout: 12000 });
    },
  },
];
