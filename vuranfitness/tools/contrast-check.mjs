#!/usr/bin/env node
// WCAG 2.x contrast gate for the vuranfitness colour tokens. No dependencies.
// Reads styles/tokens.css (or the path given as the first argument), builds the light scheme from the top-level
// :root block and the dark scheme as light plus the overrides in the prefers-color-scheme: dark block, composites
// every rgba token over the surface it sits on, and checks the pairs that matter.
// Usage: node vuranfitness/tools/contrast-check.mjs [path/to/tokens.css]   (exit 1 when a pair fails)

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

export const TOKENS_FILE = fileURLToPath(new URL('../styles/tokens.css', import.meta.url));

const TEXT = 4.5; // normal-size text
const UI = 3; // graphical objects and component boundaries (WCAG 1.4.11)

/** Finds the body of the first `{ ... }` block that starts at or after `from`, honouring nesting. */
function blockBody(css, from) {
  const open = css.indexOf('{', from);
  if (open < 0) throw new Error('contrast-check: no block found');
  let depth = 0;
  for (let i = open; i < css.length; i++) {
    if (css[i] === '{') depth++;
    else if (css[i] === '}' && --depth === 0) return { body: css.slice(open + 1, i), end: i + 1 };
  }
  throw new Error('contrast-check: unbalanced braces');
}

/** Custom properties declared directly in a block body (nested blocks are skipped). */
function declarations(body) {
  const out = {};
  let flat = '';
  let depth = 0;
  for (const ch of body) {
    if (ch === '{') depth++;
    else if (ch === '}') depth--;
    else if (depth === 0) flat += ch;
  }
  for (const m of flat.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) out[m[1]] = m[2].trim();
  return out;
}

/** Parses tokens.css text into { light, dark } maps of raw custom property values. */
export function parseTokens(cssText) {
  const css = cssText.replace(/\/\*[\s\S]*?\*\//g, '');
  const darkAt = css.search(/@media\s*\(\s*prefers-color-scheme\s*:\s*dark\s*\)/);
  if (darkAt < 0) throw new Error('contrast-check: no prefers-color-scheme: dark block');
  const rootAt = css.search(/(^|[}\s]):root\s*\{/);
  if (rootAt < 0 || rootAt > darkAt) throw new Error('contrast-check: no top-level :root block before the dark block');
  const light = declarations(blockBody(css, rootAt).body);
  const media = blockBody(css, darkAt).body;
  const innerRoot = media.search(/:root\s*\{/);
  if (innerRoot < 0) throw new Error('contrast-check: the dark block has no :root');
  const dark = { ...light, ...declarations(blockBody(media, innerRoot).body) };
  return { light, dark };
}

/** Resolves a token to a raw value, following var() references; throws on anything unresolved. */
function resolve(map, name, seen = new Set()) {
  if (seen.has(name)) throw new Error(`contrast-check: circular var() at ${name}`);
  seen.add(name);
  const raw = map[name];
  if (raw === undefined) throw new Error(`contrast-check: token ${name} is not defined`);
  const ref = raw.match(/^var\(\s*(--[\w-]+)\s*(?:,[^)]*)?\)$/);
  return ref ? resolve(map, ref[1], seen) : raw;
}

/** [r, g, b, a] (0..255, alpha 0..1) from #rgb, #rrggbb, #rrggbbaa, rgb() or rgba(). */
export function parseColour(value) {
  const v = value.trim().toLowerCase();
  let m = v.match(/^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/);
  if (m) {
    let h = m[1];
    if (h.length === 3) h = [...h].map((c) => c + c).join('');
    const n = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
    return [...n, h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1];
  }
  m = v.match(/^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/);
  if (m) {
    const a = m[4] === undefined ? 1 : m[4].endsWith('%') ? parseFloat(m[4]) / 100 : parseFloat(m[4]);
    return [+m[1], +m[2], +m[3], a];
  }
  throw new Error(`contrast-check: cannot read colour "${value}"`);
}

/** Paints a colour over an opaque base: returns an opaque [r, g, b]. */
function over(fg, base) {
  const a = fg[3];
  return [0, 1, 2].map((i) => fg[i] * a + base[i] * (1 - a));
}

function luminance(rgb) {
  const [r, g, b] = rgb.map((c) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function ratio(a, b) {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/**
 * The pairs that matter. Each is [label, foreground, background stack, minimum]. The background stack is read
 * bottom-up: the first entry must be opaque, every later entry is painted over it (an rgba tint over a surface).
 */
function pairs() {
  const list = [];
  const add = (label, fg, stack, min) => list.push({ label, fg, stack, min });
  for (const t of ['text', 'text-2', 'text-3'])
    for (const b of ['bg', 'surface', 'surface-2']) add(`${t} on ${b}`, `--vf-${t}`, [`--vf-${b}`], TEXT);
  for (const k of ['up', 'keep', 'down'])
    for (const b of ['surface', 'bg'])
      add(`${k}-text on ${k}-soft over ${b}`, `--vf-${k}-text`, [`--vf-${b}`, `--vf-${k}-soft`], TEXT);
  for (const k of ['up', 'keep', 'down']) add(`${k}-text on surface`, `--vf-${k}-text`, ['--vf-surface'], TEXT);
  for (const b of ['bg', 'surface', 'surface-2']) add(`accent on ${b}`, '--vf-accent', [`--vf-${b}`], TEXT);
  add('accent-ink on accent (filled buttons)', '--vf-accent-ink', ['--vf-accent'], TEXT);
  for (const g of ['g1', 'g2', 'g3', 'g4']) {
    add(`accent-ink on ${g} (solid badge, rest chip, skip)`, '--vf-accent-ink', [`--vf-${g}`], TEXT);
    add(`${g} on surface (group text and rings)`, `--vf-${g}`, ['--vf-surface'], TEXT);
  }
  add('accent-ink on up (check glyph)', '--vf-accent-ink', ['--vf-up'], UI);
  add('accent-ink on keep (check glyph)', '--vf-accent-ink', ['--vf-keep'], UI);
  for (const b of ['surface', 'bg', 'surface-2'])
    add(`accent-strong on accent-soft over ${b}`, '--vf-accent-strong', [`--vf-${b}`, '--vf-accent-soft'], TEXT);
  add('toast text (bg on text)', '--vf-bg', ['--vf-text'], TEXT);
  add('toast action on toast', '--vf-toast-action', ['--vf-text'], TEXT);
  add('error toast text (accent-ink on down-text)', '--vf-accent-ink', ['--vf-down-text'], TEXT);
  add('form error (down-text on down-soft over surface)', '--vf-down-text', ['--vf-surface', '--vf-down-soft'], TEXT);
  add('field border over surface vs surface', '--vf-field-border', ['--vf-surface'], UI);
  for (const t of ['text', 'text-2'])
    for (const b of ['bg', 'surface'])
      add(`${t} on field-fill over ${b}`, `--vf-${t}`, [`--vf-${b}`, '--vf-field-fill'], TEXT);
  for (let i = 1; i <= 6; i++) add(`series-${i} on surface`, `--vf-series-${i}`, ['--vf-surface'], UI);
  return list;
}

/** Runs every pair in both schemes. Returns { rows, failures }. */
export function checkContrast(cssText) {
  const schemes = parseTokens(cssText);
  const rows = [];
  for (const [scheme, map] of Object.entries(schemes)) {
    const colour = (name) => parseColour(resolve(map, name));
    for (const p of pairs()) {
      const [first, ...rest] = p.stack;
      const base0 = colour(first);
      if (base0[3] !== 1) throw new Error(`contrast-check: ${first} must be opaque to be a base (${scheme})`);
      const base = rest.reduce((acc, name) => over(colour(name), acc), base0.slice(0, 3));
      const fg = over(colour(p.fg), base); // a translucent foreground (a border) is painted over its base too
      const r = ratio(fg, base);
      rows.push({ scheme, pair: p.label, ratio: Math.round(r * 100) / 100, min: p.min, pass: r >= p.min });
    }
  }
  return { rows, failures: rows.filter((r) => !r.pass) };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const file = process.argv[2] ? path.resolve(process.argv[2]) : TOKENS_FILE;
  const { rows, failures } = checkContrast(readFileSync(file, 'utf8'));
  for (const r of rows)
    console.log(`${r.pass ? 'pass' : 'FAIL'}  ${r.scheme.padEnd(5)}  ${r.ratio.toFixed(2).padStart(5)} >= ${r.min}  ${r.pair}`);
  console.log(failures.length ? `\n${failures.length} pair(s) fail in ${file}` : `\nall ${rows.length} pairs pass`);
  process.exitCode = failures.length ? 1 : 0;
}
