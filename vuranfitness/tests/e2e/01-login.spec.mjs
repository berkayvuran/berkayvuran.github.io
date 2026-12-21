import { fresh, expect, emptyProgram, text, appUrl } from './helpers.mjs';

export const tests = [
  {
    name: 'unauthenticated visit shows the login screen',
    fn: async ({ page, base, shot }) => {
      await fresh(page, base, { signIn: false, hash: '#/home', waitFor: '.login' });
      expect(page.url().endsWith('#/login'), `url is #/login, got ${page.url()}`);
      await page.locator('#login-email').waitFor();
      expect(await page.locator('.nav').isHidden(), 'no navigation before sign-in');
      expect((await text(page, '.login__word')) === 'Vuran Fitness', 'wordmark');
      await shot('login');
    },
  },
  {
    name: 'wrong password shows an inline error',
    fn: async ({ page, base, shot }) => {
      await fresh(page, base, { signIn: false, hash: '#/login', waitFor: '.login' });
      await page.fill('#login-email', 'owner@example.com');
      await page.fill('#login-password', 'nope');
      await page.press('#login-password', 'Enter');
      await page.locator('#login-error:not([hidden])').waitFor();
      expect((await text(page, '#login-error')).includes('hatalı'), 'error text from the data layer');
      expect(page.url().endsWith('#/login'), 'still on login');
      await shot('login-error');
    },
  },
  {
    name: 'signing in on a fresh program opens the setup',
    fn: async ({ page, base, shot }) => {
      await fresh(page, base, { signIn: false, program: emptyProgram(), hash: '#/login', waitFor: '.login' });
      await page.fill('#login-email', 'owner@example.com');
      await page.fill('#login-password', 'test');
      await page.click('.login__form button[type="submit"]');
      await page.waitForSelector('.setup');
      expect(page.url().endsWith('#/setup'), `url is #/setup, got ${page.url()}`);
      expect((await page.locator('.setup__group').count()) === 4, 'four group sections');
      await shot('setup');
    },
  },
  {
    name: 'no program row shows the seed message',
    fn: async ({ page, base, shot }) => {
      await page.goto(appUrl(base, '#/login'));
      await page.waitForSelector('.layout');
      await page.evaluate(async () => {
        localStorage.clear();
        sessionStorage.clear();
        const m = await import('/vuranfitness/app/data-mock.js');
        m.__mock.reset({ program: null });
        await m.auth.signIn('owner@example.com', 'test');
      });
      await page.reload();
      await page.waitForSelector('.status-card');
      expect((await text(page, '.status-card__title')) === 'Program bulunamadı', 'title');
      expect((await text(page, '.status-card__body')).includes("Supabase'de program kaydı yok"), 'body');
      await shot('no-program');
    },
  },
];
