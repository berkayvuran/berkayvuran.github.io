// Colour contrast gate: every token pair in tools/contrast-check.mjs must pass WCAG 2.x in both schemes.
// Run from the repo root: node --test vuranfitness/tests/*.test.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { TOKENS_FILE, checkContrast, parseTokens, parseColour } from '../tools/contrast-check.mjs';

const css = readFileSync(TOKENS_FILE, 'utf8');

test('every contrast pair passes in light and dark', () => {
  const { rows, failures } = checkContrast(css);
  assert.ok(rows.some((r) => r.scheme === 'light') && rows.some((r) => r.scheme === 'dark'), 'both schemes checked');
  const list = failures.map((f) => `${f.scheme}: ${f.pair} ${f.ratio} < ${f.min}`).join('\n');
  assert.equal(failures.length, 0, `contrast failures (run node vuranfitness/tools/contrast-check.mjs):\n${list}`);
});

test('the dark scheme overrides the light one', () => {
  const { light, dark } = parseTokens(css);
  assert.notEqual(light['--vf-bg'], dark['--vf-bg']);
  assert.equal(light['--vf-font'], dark['--vf-font'], 'tokens without a dark override are inherited');
});

test('the gate fails a weak colour and refuses an undefined token', () => {
  const weak = css.replace(/--vf-text-3:\s*#[0-9a-f]+;/i, '--vf-text-3: #c8c8cc;');
  assert.ok(checkContrast(weak).failures.some((f) => f.pair.startsWith('text-3')), 'a pale text-3 must fail');
  const missing = css.replace(/--vf-toast-action:[^;]+;/g, '');
  assert.throws(() => checkContrast(missing), /--vf-toast-action/);
});

test('no purple in the palette', () => {
  // OKLCH-free check that is good enough here: a hue between 245° and 330° (HSL) with real saturation is purple.
  const { light, dark } = parseTokens(css);
  for (const [scheme, map] of Object.entries({ light, dark })) {
    for (const [name, value] of Object.entries(map)) {
      if (!/^(#|rgba?\()/i.test(value)) continue;
      const [r, g, b] = parseColour(value).map((c) => c / 255);
      const max = Math.max(r, g, b);
      const min = Math.min(r, g, b);
      const d = max - min;
      if (d < 0.15) continue; // greys and near-greys
      let h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
      h = (h * 60 + 360) % 360;
      assert.ok(h < 245 || h > 330, `${scheme} ${name} ${value} is purple (hue ${Math.round(h)}°)`);
    }
  }
});
