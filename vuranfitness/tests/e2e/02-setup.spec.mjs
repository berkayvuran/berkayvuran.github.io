import { fresh, expect, emptyProgram, text, mockState, waitSynced } from './helpers.mjs';

export const tests = [
  {
    name: 'setup: two tests, custom exercise pre-fill, start → home with planned weights',
    fn: async ({ page, base, shot }) => {
      await fresh(page, base, { program: emptyProgram(), hash: '#/home', waitFor: '.setup' });
      const a1 = page.locator('.slot-card[data-slot="A1"]');
      await a1.locator('[data-fk="setup-A1:tw"]').fill('70');
      await a1.locator('[data-fk="setup-A1:tr"]').fill('5');
      await a1.locator('[data-fk="setup-A1:tr"]').press('Tab');
      expect((await a1.locator('.slot-card__1rm').textContent()).includes('81,5'), '1RM ≈ 81,5 kg');
      expect((await a1.locator('[data-fk="setup-A1:sw"]').inputValue()) === '50', 'start weight 50');

      const b1 = page.locator('.slot-card[data-slot="B1"]');
      await b1.locator('[data-fk="setup-B1:tw"]').fill('100');
      await b1.locator('[data-fk="setup-B1:tr"]').fill('4');
      await b1.locator('[data-fk="setup-B1:tr"]').press('Tab');
      expect((await b1.locator('[data-fk="setup-B1:sw"]').inputValue()) === '65', 'B1 start weight 65');

      // "Başka…" with the same exercise as A1 pre-fills the test.
      const a2 = page.locator('.slot-card[data-slot="A2"]');
      await a2.locator('select').selectOption('__other');
      const custom = page.locator('[data-fk="setup-A2:txt"]');
      await custom.waitFor();
      await custom.fill('Fixture Alpha');
      await custom.press('Enter');
      await page.waitForFunction(() => document.querySelector('[data-fk="setup-A2:tw"]')?.value === '70');
      expect((await page.locator('[data-fk="setup-A2:tr"]').inputValue()) === '5', 'reps pre-filled');

      // A manual start weight wins.
      const b2 = page.locator('[data-fk="setup-B2:sw"]');
      await b2.fill('40');
      await b2.press('Tab');
      await shot('setup-filled');

      await page.click('[data-action="start-program"]');
      await page.waitForSelector('.home');
      expect((await text(page, '.home__week')) === 'Hafta 1 / 12', 'week header');
      expect((await text(page, '[data-planned="A1"]')) === '50 kg', 'A1 planned 50 kg');
      expect((await text(page, '[data-planned="A3"]')) === 'kilo girilecek', 'missing weights are allowed');
      await shot('home-after-setup');

      await waitSynced(page);
      const st = await mockState(page);
      const slots = Object.fromEntries(st.db.programs[0].config.slots.map((s) => [s.code, s]));
      expect(slots.A1.startWeightKg === 50 && slots.A1.test.weightKg === 70, 'A1 saved');
      expect(slots.A2.exercise === 'Fixture Alpha', 'custom exercise saved');
      expect(slots.B2.startWeightKg === 40 && slots.B2.startWeightManual === true, 'manual start saved');
      expect(slots.B1.startWeightKg === 65, 'B1 saved');

      // A reload does not send him back to setup (missing weights are asked later), but the card offers it.
      await page.reload();
      await page.waitForSelector('.home');
      await page.click('[data-action="open-setup"]');
      await page.waitForSelector('.setup');
    },
  },
  {
    name: 'a program with no start weight at all opens the setup even when this device finished a setup before (database reset)',
    fn: async ({ page, base }) => {
      await fresh(page, base, { program: emptyProgram(), hash: '#/home', waitFor: '.setup' });
      await page.evaluate(() => localStorage.setItem('vf.setup.done.fixture-program', '1'));
      await page.reload();
      await page.waitForSelector('.setup');
      expect((await page.locator('.slot-card').count()) > 0, 'setup cards shown');
    },
  },
];
