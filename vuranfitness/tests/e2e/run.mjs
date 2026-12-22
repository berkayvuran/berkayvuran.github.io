#!/usr/bin/env node
// Minimal E2E runner for vuranfitness (no @playwright/test on this machine; the playwright library is used
// directly). Serves the repo root on a free port, runs every tests/e2e/*.spec.mjs in two projects:
//   mini     iPhone 13 Mini emulation on WebKit   (the gym phone)
//   desktop  1440x900 on Chromium                  (planning and review)
// Usage: node vuranfitness/tests/e2e/run.mjs [--project mini|desktop] [--grep text] [--headed] [--pw <playwright dir>]
// --shard i/n runs every n-th test starting at i (1-based): several shards at once finish sooner.
// Screenshots of failures (and of every step when --shots is given) go to tests/e2e/.out/ (git-ignored).

import { createServer } from 'node:http';
import { readFile, readdir, mkdir, stat } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '../../..');
const outDir = path.join(here, '.out');
const args = process.argv.slice(2);
const opt = (name, def) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : def;
};
const flag = (name) => args.includes(name);

const pwDir = opt('--pw', process.env.PLAYWRIGHT_DIR || defaultPlaywrightDir());
const require = createRequire(import.meta.url);
const playwright = require(pwDir);

function defaultPlaywrightDir() {
  // The playwright library cached by `npx playwright` on this machine; override with --pw or PLAYWRIGHT_DIR.
  return '/Users/berkay.vuran/.npm/_npx/1ac7a353d0211b1f/node_modules/playwright';
}

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json',
  '.png': 'image/png', '.gif': 'image/gif', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.woff2': 'font/woff2',
};

async function serve() {
  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://x');
      let p = decodeURIComponent(url.pathname);
      if (p.endsWith('/')) p += 'index.html';
      const file = path.join(repoRoot, p);
      if (!file.startsWith(repoRoot)) throw new Error('outside root');
      const st = await stat(file).catch(() => null);
      if (!st || !st.isFile()) { res.writeHead(404); res.end('not found'); return; }
      const body = await readFile(file);
      res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
      res.end(body);
    } catch (e) {
      res.writeHead(500); res.end(String(e));
    }
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { server, base: `http://127.0.0.1:${server.address().port}` };
}

const PROJECTS = {
  mini: { browser: 'webkit', context: () => ({ ...playwright.devices['iPhone 13 Mini'], locale: 'tr-TR', timezoneId: 'Europe/Istanbul' }) },
  desktop: { browser: 'chromium', context: () => ({ viewport: { width: 1440, height: 900 }, locale: 'tr-TR', timezoneId: 'Europe/Istanbul' }) },
};

async function loadSpecs() {
  const files = (await readdir(here)).filter((f) => f.endsWith('.spec.mjs')).sort();
  const specs = [];
  for (const f of files) {
    const mod = await import(pathToFileURL(path.join(here, f)).href);
    const tests = mod.tests || mod.default || [];
    for (const t of tests) specs.push({ file: f, ...t });
  }
  return specs;
}

async function main() {
  await mkdir(outDir, { recursive: true });
  const { server, base } = await serve();
  const grep = opt('--grep', null);
  const only = opt('--project', null);
  const headed = flag('--headed');
  const shots = flag('--shots');
  const [shard, shards] = opt('--shard', '1/1').split('/').map(Number);
  const specs = (await loadSpecs()).filter((t) => !grep || `${t.file} ${t.name}`.includes(grep)).filter((_, i) => i % shards === shard - 1);
  let failed = 0, passed = 0, skipped = 0;
  const started = Date.now();
  for (const [projectName, project] of Object.entries(PROJECTS)) {
    if (only && only !== projectName) continue;
    const browser = await playwright[project.browser].launch({ headless: !headed });
    for (const t of specs) {
      if (t.projects && !t.projects.includes(projectName)) { skipped++; continue; }
      const context = await browser.newContext(project.context());
      const page = await context.newPage();
      const consoleErrors = [];
      page.on('pageerror', (e) => consoleErrors.push(`pageerror: ${e.message}`));
      page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(`console: ${m.text()}`); });
      const label = `[${projectName}] ${t.file} › ${t.name}`;
      const t0 = Date.now();
      try {
        await t.fn({ page, context, base, project: projectName, shot: async (name) => {
          if (shots) await page.screenshot({ path: path.join(outDir, `${projectName}-${safe(t.name)}-${safe(name)}.png`), fullPage: false });
        } });
        if (!t.allowConsoleErrors && consoleErrors.length) throw new Error(`console errors:\n  ${consoleErrors.join('\n  ')}`);
        passed++;
        console.log(`ok   ${label} (${Date.now() - t0} ms)`);
      } catch (e) {
        failed++;
        const shotPath = path.join(outDir, `FAIL-${projectName}-${safe(t.name)}.png`);
        await page.screenshot({ path: shotPath, fullPage: true }).catch(() => {});
        console.log(`FAIL ${label}\n     ${String(e.message || e).split('\n').join('\n     ')}\n     screenshot: ${shotPath}`);
      } finally {
        await context.close();
      }
    }
    await browser.close();
  }
  server.close();
  console.log(`\n${passed} passed, ${failed} failed, ${skipped} skipped in ${((Date.now() - started) / 1000).toFixed(1)} s`);
  process.exit(failed ? 1 : 0);
}

function safe(s) {
  return String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
}

main().catch((e) => { console.error(e); process.exit(2); });
