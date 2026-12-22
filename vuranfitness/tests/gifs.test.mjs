// Every illustration the map names exists, and no file is left without an exercise.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { EXERCISE_GIFS, gifFor } from '../app/gifs.js';

const files = readdirSync(new URL('../exercise-gifs/', import.meta.url)).filter((f) => f.endsWith('.gif'));

test('the map and the files match', () => {
  const used = new Set(Object.values(EXERCISE_GIFS));
  assert.deepEqual([...used].filter((f) => !files.includes(f)), [], 'named but missing');
  assert.deepEqual(files.filter((f) => !used.has(f)), [], 'files no exercise uses');
});

test('an unknown exercise has no illustration', () => {
  assert.equal(gifFor('Fixture Alpha'), null);
  assert.equal(gifFor(''), null);
});
