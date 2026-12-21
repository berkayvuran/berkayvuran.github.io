// PWA: with ?sw=1 the mock app registers the service worker; after the first visit it must boot offline.
// The offline reload itself runs on Chromium only: Playwright's WebKit build reports an internal error when a
// service-worker navigation happens with the context offline. On the phone project the test still proves that
// our worker takes control and that the shell (index.html + main.js) is in the cache.
import { expect } from './helpers.mjs';

const url = (base, hash = '#/login') => `${base}/vuranfitness/?mock=1&sw=1${hash}`;

async function waitForOurWorker(page) {
  await page.waitForFunction(
    () => navigator.serviceWorker && navigator.serviceWorker.controller
      && navigator.serviceWorker.controller.scriptURL.endsWith('/vuranfitness/sw.js'),
    null,
    { timeout: 15000 },
  );
  await page.waitForFunction(async () => {
    const keys = await caches.keys();
    const name = keys.find((k) => /^vf-[0-9a-f]{10}$/.test(k));
    if (!name) return false;
    const c = await caches.open(name);
    return !!(await c.match('/vuranfitness/index.html')) && !!(await c.match('/vuranfitness/app/main.js'));
  }, null, { timeout: 15000 });
}

export const tests = [
  {
    name: 'service worker takes control and caches the shell',
    fn: async ({ page, base }) => {
      await page.goto(url(base));
      await page.waitForSelector('.layout');
      await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
      await waitForOurWorker(page);
      const cached = await page.evaluate(async () => {
        const keys = await caches.keys();
        const c = await caches.open(keys.find((k) => /^vf-[0-9a-f]{10}$/.test(k)));
        return (await c.keys()).length;
      });
      expect(cached >= 10, `shell precached (${cached} entries)`);
    },
  },
  {
    name: 'the app boots offline on reload',
    projects: ['desktop'],
    fn: async ({ page, context, base, shot }) => {
      await page.goto(url(base));
      await page.waitForSelector('.layout');
      await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
      await waitForOurWorker(page);
      await context.setOffline(true);
      const res = await page.reload();
      expect(res && res.status() === 200, `offline reload served by the worker, status ${res && res.status()}`);
      await page.waitForSelector('.login', { timeout: 15000 });
      expect((await page.title()).includes('Vuran Fitness'), `title after offline boot: ${await page.title()}`);
      await shot('offline-boot');
      await context.setOffline(false);
    },
  },
  {
    name: 'manifest and icons are reachable and the manifest points at the app scope',
    fn: async ({ page, base }) => {
      const res = await page.request.get(`${base}/vuranfitness/manifest.webmanifest`);
      expect(res.status() === 200, 'manifest 200');
      const m = await res.json();
      expect(m.scope === '/vuranfitness/' && m.start_url === '/vuranfitness/', 'scope and start_url');
      for (const icon of m.icons) {
        const r = await page.request.get(`${base}/vuranfitness/${icon.src}`);
        expect(r.status() === 200, `icon ${icon.src} 200`);
      }
      const touch = await page.request.get(`${base}/vuranfitness/icons/apple-touch-icon.png`);
      expect(touch.status() === 200, 'apple-touch-icon 200');
    },
  },
];
