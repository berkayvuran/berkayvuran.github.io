#!/usr/bin/env node
// Writes the service worker's VERSION from the contents of its SHELL files, so a release can never ship with a
// stale cache name. Run before every deploy, from the repo root:
//   node vuranfitness/tools/bump-sw.mjs
// Idempotent: same files, same VERSION, sw.js untouched. Prints the version. No dependencies.
// vuranfitness/tests/sw.test.mjs imports the helpers below and fails when VERSION is stale.

import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

/** The app folder (vuranfitness/). */
export const APP_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const SW_FILE = path.join(APP_DIR, 'sw.js');

const SHELL_RE = /const SHELL = (\[[\s\S]*?\]);/;
const VERSION_RE = /const VERSION = '([^']*)';/;

/**
 * Reads the SHELL array literal (paths relative to the app folder) out of sw.js source.
 * @param {string} swSource
 * @returns {string[]}
 */
export function readShell(swSource) {
  const m = SHELL_RE.exec(swSource);
  if (!m) throw new Error('sw.js: `const SHELL = [...];` not found');
  const shell = new Function(`return ${m[1]};`)();
  if (!Array.isArray(shell) || !shell.every(p => typeof p === 'string')) {
    throw new Error('sw.js: SHELL must be a plain array literal of string paths');
  }
  return shell;
}

/**
 * The VERSION currently written in sw.js source.
 * @param {string} swSource
 * @returns {string}
 */
export function readVersion(swSource) {
  const m = VERSION_RE.exec(swSource);
  if (!m) throw new Error("sw.js: `const VERSION = '...';` not found");
  return m[1];
}

/**
 * 'vf-' + the first 10 hex chars of SHA-256 over every SHELL file, in SHELL order (path, NUL, raw bytes, NUL).
 * sw.js itself is never part of the hash.
 * @param {string[]} shell paths relative to appDir
 * @param {string} [appDir]
 * @returns {string}
 */
export function computeVersion(shell, appDir = APP_DIR) {
  const h = createHash('sha256');
  for (const p of shell) {
    if (p === 'sw.js') continue;
    h.update(p);
    h.update('\0');
    h.update(readFileSync(path.join(appDir, p)));
    h.update('\0');
  }
  return 'vf-' + h.digest('hex').slice(0, 10);
}

/**
 * Rewrites VERSION in sw.js when it differs. Returns the version.
 * @returns {{ version: string, changed: boolean }}
 */
export function bump() {
  const src = readFileSync(SW_FILE, 'utf8');
  const version = computeVersion(readShell(src));
  if (readVersion(src) === version) return { version, changed: false };
  writeFileSync(SW_FILE, src.replace(VERSION_RE, `const VERSION = '${version}';`));
  return { version, changed: true };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const { version, changed } = bump();
  console.log(`${version}${changed ? ' (sw.js updated)' : ' (unchanged)'}`);
}
