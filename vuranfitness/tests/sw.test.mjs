// Service worker release safety: VERSION must match the SHELL files' contents, and SHELL must list every file the
// app can load (a module outside SHELL is not precached, so the app would not boot offline).
// Run from the repo root: node --test vuranfitness/tests/*.test.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import path from 'node:path';
import { APP_DIR, SW_FILE, readShell, readVersion, computeVersion } from '../tools/bump-sw.mjs';

const src = readFileSync(SW_FILE, 'utf8');
const shell = readShell(src);
const FIX = 'run node vuranfitness/tools/bump-sw.mjs';

/** Every file under dir (relative to the app folder, forward slashes). */
const walk = rel => {
  const abs = path.join(APP_DIR, rel);
  if (!existsSync(abs)) return [];
  return readdirSync(abs, { withFileTypes: true }).flatMap(d => {
    const p = `${rel}/${d.name}`;
    return d.isDirectory() ? walk(p) : [p];
  });
};

test('every SHELL entry exists on disk and is listed once', () => {
  const missing = shell.filter(p => !existsSync(path.join(APP_DIR, p)) || !statSync(path.join(APP_DIR, p)).isFile());
  assert.deepEqual(missing, [], `SHELL lists files that do not exist: ${missing.join(', ')}`);
  const dupes = shell.filter((p, i) => shell.indexOf(p) !== i);
  assert.deepEqual(dupes, [], `SHELL lists files twice: ${dupes.join(', ')}`);
  assert.ok(!shell.includes('sw.js'), 'sw.js must not be in SHELL');
});

test('SHELL lists every app file (app/**, styles/*, vendor/*, icons/*, index.html, manifest)', () => {
  const required = [
    'index.html',
    'manifest.webmanifest',
    ...walk('app'),
    ...walk('styles'),
    ...walk('vendor'),
    ...walk('icons'),
  ].filter(p => !path.basename(p).startsWith('.'));
  const listed = new Set(shell);
  const missing = required.filter(p => !listed.has(p));
  assert.deepEqual(missing, [], `add to SHELL in vuranfitness/sw.js, then ${FIX}: ${missing.join(', ')}`);
});

test('every file a SHELL file references (imports, CSS url(), index.html href/src) is in SHELL', () => {
  const listed = new Set(shell);
  const unlisted = [];
  const refs = (p, re, group) => {
    const code = readFileSync(path.join(APP_DIR, p), 'utf8');
    for (const m of code.matchAll(re)) {
      const ref = m[group].split(/[?#]/)[0];
      if (!ref || /^(?:[a-z]+:|\/\/|\/|#)/i.test(ref)) continue; // other origin, absolute, data: or fragment
      const target = path.posix.normalize(path.posix.join(path.posix.dirname(p), ref));
      if (!listed.has(target)) unlisted.push(`${p} -> ${target}`);
    }
  };
  for (const p of shell.filter(f => f.endsWith('.css'))) refs(p, /url\(\s*(['"]?)([^'")]+)\1\s*\)/g, 2);
  refs('index.html', /\b(?:href|src)\s*=\s*(['"])([^'"]+)\1/g, 2);
  for (const p of shell.filter(f => /\.m?js$/.test(f) && !f.startsWith('vendor/'))) {
    const code = readFileSync(path.join(APP_DIR, p), 'utf8');
    const re = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)(['"])(\.{1,2}\/[^'"]+)\1/g;
    for (const m of code.matchAll(re)) {
      const target = path.posix.normalize(path.posix.join(path.posix.dirname(p), m[2]));
      if (!listed.has(target)) unlisted.push(`${p} -> ${target}`);
    }
  }
  assert.deepEqual(unlisted, [], `files referenced but not in SHELL (add them, then ${FIX}): ${unlisted.join(', ')}`);
});

test('VERSION matches the SHELL files (bumped for this release)', () => {
  const expected = computeVersion(shell);
  assert.equal(readVersion(src), expected,
    `sw.js VERSION is ${readVersion(src)} but the shell files hash to ${expected}: ${FIX}`);
});
