import { fresh, expect, historyWeeks } from './helpers.mjs';

const SCREENS = ['#/home', '#/workout/A', '#/program', '#/week/1', '#/progress', '#/settings'];

async function audit(page, checkSize) {
  return page.evaluate((checkSize) => {
    const out = [];
    const els = document.querySelectorAll('button, a[href], input:not([type="hidden"]), select, textarea, [role="switch"], summary');
    for (const el of els) {
      const r = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      if (!r.width || !r.height || style.visibility === 'hidden' || el.closest('[hidden]')) continue;
      const name = (el.getAttribute('aria-label') || el.textContent || el.getAttribute('title') || '').trim() ||
        (el.id && document.querySelector(`label[for="${el.id}"]`)?.textContent.trim()) ||
        el.closest('label')?.textContent.trim() || '';
      if (!name) out.push(`no accessible name: ${el.outerHTML.slice(0, 120)}`);
      if (!checkSize) continue;
      // Inline text links inside tables are exempt (the whole row is not the target); everything else is 44 px.
      if (el.matches('.tbl a.link')) continue;
      const minH = 43.5;
      if (r.height < minH) out.push(`${Math.round(r.width)}x${Math.round(r.height)} ${el.className || el.tagName} "${name.slice(0, 30)}"`);
    }
    return out;
  }, checkSize);
}

export const tests = [
  {
    name: 'every control has a name; phone tap targets are at least 44 px',
    fn: async ({ page, base, project }) => {
      await fresh(page, base, { history: historyWeeks(2), hash: '#/home', waitFor: '.home' });
      const problems = [];
      for (const hash of SCREENS) {
        await page.evaluate((h) => { location.hash = h; }, hash);
        await page.waitForFunction((h) => document.querySelector('.layout')?.dataset.route === h.split('/')[1], hash);
        await page.waitForTimeout(100);
        for (const p of await audit(page, project === 'mini')) problems.push(`${hash}: ${p}`);
      }
      expect(problems.length === 0, `\n  ${problems.join('\n  ')}`);
    },
  },
  {
    name: 'dialogs trap focus and close on Escape',
    projects: ['desktop'],
    fn: async ({ page, base }) => {
      await fresh(page, base, { hash: '#/home', waitFor: '.home' });
      await page.focus('[data-action="skip"]');
      await page.keyboard.press('Enter');
      await page.locator('.sheet--confirm').waitFor();
      for (let i = 0; i < 6; i++) {
        await page.keyboard.press('Tab');
        expect(await page.evaluate(() => !!document.activeElement.closest('.sheet')), 'focus stays inside the dialog');
      }
      await page.keyboard.press('Escape');
      await page.waitForSelector('.sheet-root', { state: 'detached' });
      const active = await page.evaluate(() => document.activeElement?.outerHTML?.slice(0, 120));
      expect(active?.includes('data-action="skip"'), `focus returns to the opener: ${active}`);
      expect((await page.locator('.pill[data-code="A"]').getAttribute('data-state')) === 'open', 'Escape did not skip');
    },
  },
];
