import { readFile } from 'node:fs/promises';
import { fresh, expect, text, historyWeeks, mockState, waitSynced, confirm } from './helpers.mjs';

export const tests = [
  {
    name: 'progress: two charts with paths, lift cards with goals, all-exercises select, cycle table',
    fn: async ({ page, base, shot }) => {
      const hist = historyWeeks(5);
      hist.settings = { goals: { bodyWeightKg: 80, oneRM: { A1: 75 } } };
      hist.bodyWeights.push({ week_no: 13, weight_kg: 79.5, measured_on: '2026-12-01' }); // rest week
      await fresh(page, base, { history: hist, hash: '#/progress', waitFor: '.progress' });
      await page.waitForSelector('#chart-main svg path');
      expect((await page.locator('#chart-main svg path').count()) > 0, 'main chart has paths');
      expect((await page.locator('#chart-bw svg path').count()) > 0, 'body-weight chart has paths');
      const bwAxis = await page.locator('#chart-bw .vf-axis-x text').allTextContents();
      expect(bwAxis[bwAxis.length - 1] === 'Din.', `rest week is the last body-weight tick: ${bwAxis.join(',')}`);
      expect((await page.locator('#chart-bw svg').getAttribute('aria-label')).includes('Dinlenme haftası 79,5 kg'), 'rest-week weight charted');
      await page.locator('#chart-bw').scrollIntoViewIfNeeded();
      await shot('body-weight-chart');
      expect((await page.locator('.chart svg').count()) >= 3, 'three charts incl. all exercises');
      expect((await page.locator('#chart-main .vf-dot').count()) > 0, 'dots on logged weeks');
      const goal = await text(page, '.lift-card[data-slot="A1"] .lift-card__goal');
      expect(goal.startsWith('Hedefe') || goal.startsWith('Hedef aşıldı'), `goal delta: ${goal}`);
      expect((await page.locator('.vf-legend__item').count()) >= 3, 'legend items');
      await shot('progress');
      await page.locator('[data-fk="progress-slot"]').selectOption('B2');
      await page.waitForFunction(() => document.querySelector('#chart-ex svg')?.getAttribute('aria-label')?.includes('Fixture Hotel') ?? document.querySelector('#chart-ex svg') !== null);
      expect((await page.locator('.tbl--cycle tbody tr').count()) === 13, '12 weeks + rest week rows');
      expect((await page.locator('.tbl--cycle .ct--done').count()) === 15, '5 weeks × 3 done');
      await page.locator('#cycle').scrollIntoViewIfNeeded();
      await shot('progress-cycle');
      // Resize redraws the chart to the new width (desktop only meaningfully).
      await page.click('.tbl--cycle a[href="#/week/2"]');
      await page.waitForSelector('.week[data-week="2"]');
    },
  },
  {
    name: 'settings: sound toggle, goals, CSV export download, sync, version, sign out',
    fn: async ({ page, base, shot }) => {
      await fresh(page, base, { history: historyWeeks(1), hash: '#/settings', waitFor: '.settings' });
      expect(/^\d+\.\d+\.\d+$/.test(await text(page, '[data-version]')), 'version shown');
      const sw = page.locator('[data-action="sound"]');
      expect((await sw.getAttribute('aria-checked')) === 'true', 'sound on by default');
      await sw.click();
      expect((await sw.getAttribute('aria-checked')) === 'false', 'sound off');
      expect((await page.evaluate(() => localStorage.getItem('vf.audio.enabled'))) === '0', 'audio module disabled');

      const g = page.locator('[data-fk="goal-A1"]');
      await g.fill('80');
      await g.press('Enter');
      await waitSynced(page);
      const st = await mockState(page);
      expect(st.db.settings[0]?.data?.goals?.oneRM?.A1 === 80, 'goal saved');
      expect(st.db.settings[0]?.data?.sound === false, 'sound saved in settings');

      const [download] = await Promise.all([page.waitForEvent('download'), page.click('[data-action="csv"]')]);
      expect(download.suggestedFilename().endsWith('.csv'), `csv filename ${download.suggestedFilename()}`);
      const p = await download.path();
      const csv = await readFile(p, 'utf8');
      expect(csv.includes('hafta;antrenman;hareket;set;kilo;tekrar'), 'csv header');
      expect(csv.split('\n').filter((l) => l.trim()).length === 1 + 45, `45 set rows, got ${csv.split('\n').length}`);
      expect(csv.includes(';Fixture Alpha;1;50;'), 'row with decimal-comma weight');
      await shot('settings');

      await page.click('[data-action="flush"]');
      expect((await text(page, '[data-sync-count]')) === '0', 'nothing pending');

      await page.click('[data-action="sign-out"]');
      await page.locator('.sheet--confirm').waitFor();
      await confirm(page);
      await page.waitForSelector('.login');
      expect(page.url().endsWith('#/login'), 'back on login');
    },
  },
  {
    name: 'home: body weight for this week in one entry; exercise note is saved with the first set',
    fn: async ({ page, base, shot }) => {
      await fresh(page, base, { hash: '#/home', waitFor: '.home' });
      await page.click('[data-action="bw-edit"]');
      const bw = page.locator('[data-fk="home-bw"]');
      await bw.fill('82,5');
      await bw.press('Enter');
      await page.waitForFunction(() => document.querySelector('[data-bw]')?.textContent === 'Bu hafta: 82,5 kg');
      await shot('body-weight');
      await waitSynced(page);
      let st = await mockState(page);
      const row = st.db.body_weights.find((b) => b.week_no === 1);
      expect(row && Number(row.weight_kg) === 82.5 && /^\d{4}-\d{2}-\d{2}$/.test(row.measured_on), 'body weight row with measured_on');

      // Note typed before any set → written with set 1.
      await page.click('.wcard [data-action="start"]');
      await page.waitForSelector('.ex[data-slot="A1"]');
      await page.click('.ex__notes-sum');
      await page.fill('[data-fk="wo-A1-note"]', 'Dirsekler içeride');
      await page.click('.set[data-set="1"] .set__check');
      await page.locator('.set[data-set="1"].is-done').waitFor();
      await waitSynced(page);
      st = await mockState(page);
      const s1 = st.db.set_logs.find((s) => s.slot_code === 'A1' && s.set_no === 1);
      expect(s1?.note === 'Dirsekler içeride', `note on set 1: ${JSON.stringify(s1)}`);
    },
  },
  {
    name: 'dark mode screens',
    fn: async ({ page, base, shot }) => {
      await page.emulateMedia({ colorScheme: 'dark' });
      await fresh(page, base, { history: historyWeeks(3), hash: '#/home', waitFor: '.home' });
      await shot('dark-home');
      await page.click('.wcard [data-action="start"]');
      await page.waitForSelector('.wo .ex');
      await page.click('.set[data-set="1"] .set__check');
      await page.locator('.rest:not([hidden])').waitFor();
      await page.waitForTimeout(350);
      await shot('dark-workout');
      await page.click('.rest:not([hidden]) .rest__skip');
      await page.goto(page.url().replace(/#.*$/, '#/progress'));
      await page.waitForSelector('#chart-main svg path');
      await shot('dark-progress');
      await page.goto(page.url().replace(/#.*$/, '#/program'));
      await page.waitForSelector('.program');
      await shot('dark-program');
    },
  },
];
