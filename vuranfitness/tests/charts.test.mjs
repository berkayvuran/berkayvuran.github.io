// Unit tests for app/charts.js (pure string output, no DOM). Run: node --test vuranfitness/tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { lineChart, legend, sparkline, mount, niceScale, formatKg } from '../app/charts.js';

const count = (s, re) => (s.match(re) || []).length;
const EM_DASH = '\u2014';

const sample = () => [
  {
    id: 'bench',
    label: 'Bench 1RM',
    color: 'var(--vf-series-1)',
    // weeks 1-3 logged, 4 missing (gap), 5-6 logged, 7 alone after another gap
    points: [
      { x: 1, y: 60 }, { x: 2, y: 62.5 }, { x: 3, y: 65 }, { x: 4, y: null },
      { x: 5, y: 67.5 }, { x: 6, y: 70 }, { x: 7, y: null }, { x: 8, y: 72.5 },
    ],
  },
  {
    id: 'squat',
    label: 'Squat 1RM',
    color: 'var(--vf-series-2)',
    points: [{ x: 1, y: 80 }, { x: 2, y: 85 }, { x: 3, y: 90 }],
  },
];

test('niceScale picks readable steps and snaps bounds', () => {
  const a = niceScale(37.5, 105, 5);
  assert.equal(a.step, 25);
  assert.equal(a.min, 25);
  assert.equal(a.max, 125);
  assert.deepEqual(a.ticks, [25, 50, 75, 100, 125]);

  const b = niceScale(78.2, 81.4, 5);
  assert.equal(b.step, 2.5);
  assert.ok(b.min <= 78.2 && b.max >= 81.4);

  const c = niceScale(40, 120, 5);
  assert.equal(c.step, 20);
  assert.deepEqual(c.ticks, [40, 60, 80, 100, 120]);

  const d = niceScale(0, 1800, 5);
  assert.ok([500, 1000].includes(d.step) || d.step === 500, `step ${d.step}`);

  for (const s of [a, b, c, d]) {
    assert.ok([2.5, 5, 10, 20, 25, 50].some((base) => {
      const r = s.step / base;
      return Math.abs(r - Math.round(r)) < 1e-9 && Math.log10(Math.round(r)) % 1 === 0;
    }), `step ${s.step} is a readable step`);
  }
});

test('niceScale never returns NaN for degenerate input', () => {
  for (const [lo, hi] of [[80, 80], [NaN, NaN], [undefined, 5], [10, 2], [Infinity, 3], [0, 0]]) {
    const s = niceScale(lo, hi, 5);
    assert.ok(Number.isFinite(s.min) && Number.isFinite(s.max) && Number.isFinite(s.step), `${lo},${hi}`);
    assert.ok(s.max > s.min);
    assert.ok(s.ticks.length >= 2);
  }
  const same = niceScale(80, 80);
  assert.ok(same.min < 80 && same.max > 80);
});

test('formatKg uses a Turkish decimal comma and drops ",0"', () => {
  assert.equal(formatKg(42.5), '42,5 kg');
  assert.equal(formatKg(40), '40 kg');
  assert.equal(formatKg(40.0), '40 kg');
  assert.equal(formatKg(41.25), '41,25 kg');
  assert.equal(formatKg(0), '0 kg');
  assert.equal(formatKg(82.5, ''), '82,5');
  assert.equal(formatKg(null), '-');
  assert.equal(formatKg(NaN), '-');
});

test('lineChart draws one path per contiguous run and one dot per logged point', () => {
  const svg = lineChart({ series: sample(), weeks: 12, yLabel: 'kg' });
  // bench runs: [1,2,3] [5,6] [8] -> 2 paths (a single point has no path); squat: [1,2,3] -> 1 path
  assert.equal(count(svg, /class="vf-line"/g), 3);
  // bench 6 logged + squat 3 logged
  assert.equal(count(svg, /class="vf-dot"/g), 9);
  assert.equal(count(svg, /class="vf-hit"/g), 9);
  assert.equal(count(svg, /class="vf-end-label"/g), 2);
  assert.match(svg, /<circle class="vf-dot" data-series="bench" data-x="8" data-y="72.5"/);
  assert.match(svg, />72,5</);
  assert.match(svg, />90</);
  for (let w = 1; w <= 12; w++) assert.ok(svg.includes(`>H${w}<`), `H${w} label`);
  assert.doesNotMatch(svg, /H13/);
});

test('lineChart output is responsive, accessible and free of NaN', () => {
  const svg = lineChart({ series: sample(), weeks: 12, yLabel: 'kg', title: '1 tekrar max' });
  assert.match(svg, /^<svg [^>]*viewBox="0 0 360 220"/);
  assert.match(svg, /width="100%"/);
  assert.match(svg, /preserveAspectRatio="xMidYMid meet"/);
  assert.match(svg, /role="img"/);
  assert.match(svg, /aria-label="1 tekrar max\. Bench 1RM: H8 72,5 kg; Squat 1RM: H3 90 kg"/);
  assert.match(svg, /<title>1 tekrar max<\/title>/);
  assert.doesNotMatch(svg, /NaN|undefined|Infinity/);
  assert.ok(!svg.includes(EM_DASH));
  // only token colours
  const colours = [...svg.matchAll(/(?:fill|stroke)="([^"]+)"/g)].map((m) => m[1]);
  for (const c of colours) assert.ok(/^var\(--vf-[a-z0-9-]+\)$/.test(c) || c === 'none' || c === 'transparent', c);
  // text never smaller than 11px
  for (const m of svg.matchAll(/font-size="([\d.]+)"/g)) assert.ok(Number(m[1]) >= 11);
});

test('goals produce dashed reference lines with a label and widen the scale', () => {
  const svg = lineChart({
    series: sample(),
    weeks: 12,
    goals: [{ label: 'Bench hedef', y: 100 }, { y: 140, color: 'var(--vf-series-2)' }],
  });
  assert.equal(count(svg, /class="vf-goal"/g), 2);
  assert.equal(count(svg, /stroke-dasharray="6 4"/g), 2);
  assert.match(svg, /class="vf-goal"[^>]*stroke="var\(--vf-text-2\)"/);
  assert.match(svg, />Bench hedef 100</);
  assert.match(svg, />Hedef 140</);
  assert.match(svg, />140</); // the y axis reaches the goal
  assert.doesNotMatch(svg, /NaN/);
});

test('empty series render the frame and "Henüz veri yok" without throwing', () => {
  for (const series of [[], undefined, null, [{ id: 'x', label: 'X', points: [{ x: 1, y: null }] }]]) {
    const svg = lineChart({ series, weeks: 12 });
    assert.match(svg, /Henüz veri yok/);
    assert.match(svg, />H1</);
    assert.match(svg, /class="vf-grid"/);
    assert.equal(count(svg, /class="vf-dot"/g), 0);
    assert.match(svg, /aria-label="[^"]*Henüz veri yok/);
    assert.doesNotMatch(svg, /NaN|undefined/);
  }
  assert.doesNotThrow(() => lineChart());
});

test('lineChart survives odd input: one week, one point, unsorted, out of range, bad colours', () => {
  const cases = [
    { series: [{ id: 'a', label: 'A', points: [{ x: 1, y: 70 }] }], weeks: 1 },
    { series: [{ id: 'a', label: 'A', points: [{ x: 3, y: 70 }, { x: 1, y: 60 }, { x: 2, y: 65 }] }] },
    { series: [{ id: 'a', label: 'A', points: [{ x: 0, y: 5 }, { x: 13, y: 9 }, { x: 2, y: 'x' }, { x: 4, y: 50 }] }] },
    { series: [{ id: 'a', label: 'A', points: null }], width: 'wide', height: undefined, weeks: NaN },
  ];
  for (const c of cases) {
    const svg = lineChart(c);
    assert.doesNotMatch(svg, /NaN|undefined|Infinity/);
  }
  const unsorted = lineChart(cases[1]);
  assert.equal(count(unsorted, /class="vf-line"/g), 1);
  assert.match(unsorted, />70</);
  const bad = lineChart({ series: [{ id: 'a', label: 'A', color: 'red;"><script>', points: [{ x: 1, y: 1 }, { x: 2, y: 2 }] }] });
  assert.doesNotMatch(bad, /script/);
  assert.match(bad, /stroke="var\(--vf-series-1\)"/);
});

test('labels and ids are escaped', () => {
  const svg = lineChart({
    series: [{ id: 'a"b', label: '<b>Bench</b> & co', points: [{ x: 1, y: 1 }, { x: 2, y: 2 }] }],
    goals: [{ label: '<i>', y: 3 }],
  });
  assert.ok(!svg.includes('<b>') && !svg.includes('<i>'));
  assert.match(svg, /&lt;b&gt;Bench&lt;\/b&gt; &amp; co/);
  assert.match(svg, /data-series="a&quot;b"/);
});

test('legend lists one item per series with data-series', () => {
  const html = legend(sample());
  assert.match(html, /^<ul class="vf-legend">/);
  assert.equal(count(html, /<li class="vf-legend__item"/g), 2);
  assert.match(html, /data-series="bench"/);
  assert.match(html, /stroke="var\(--vf-series-2\)"/);
  assert.match(html, />Squat 1RM</);
  assert.equal(legend([]), '<ul class="vf-legend"></ul>');
  assert.equal(legend(undefined), '<ul class="vf-legend"></ul>');
});

test('sparkline draws a line with an end dot and handles gaps and empties', () => {
  const s = sparkline({ points: [70, 71, null, 72.5, 73], color: 'var(--vf-series-3)' });
  assert.match(s, /^<svg class="vf-sparkline"/);
  assert.equal(count(s, /<path /g), 2);
  assert.equal(count(s, /class="vf-dot"/g), 1);
  assert.match(s, /aria-label="Eğilim: 70 kg → 73 kg"/);
  assert.doesNotMatch(s, /NaN/);
  const flat = sparkline({ points: [{ x: 1, y: 80 }, { x: 2, y: 80 }] });
  assert.doesNotMatch(flat, /NaN/);
  const one = sparkline({ points: [80] });
  assert.doesNotMatch(one, /NaN/);
  const empty = sparkline({ points: [] });
  assert.match(empty, /aria-label="Henüz veri yok"/);
  assert.doesNotThrow(() => sparkline());
});

test('a dashed series is dashed throughout and its end label carries the short name', () => {
  const svg = lineChart({
    series: [
      { id: 'a', label: 'Alpha 1RM', short: 'Alpha', points: [{ x: 1, y: 60 }, { x: 2, y: 62 }] },
      { id: 'b', label: 'Bravo', short: 'Bravo', dash: true, points: [{ x: 1, y: 40 }, { x: 2, y: 42.5 }] },
    ],
    weeks: 12,
  });
  assert.match(svg, /class="vf-line" data-series="b"[^>]*stroke-dasharray="7 4"/);
  assert.doesNotMatch(svg, /class="vf-line" data-series="a"[^>]*stroke-dasharray/);
  assert.match(svg, /<tspan class="vf-end-name"[^>]*>Alpha<\/tspan> 62</);
  assert.match(svg, /<tspan class="vf-end-name"[^>]*>Bravo<\/tspan> 42,5</);
  const html = legend([{ id: 'b', label: 'Bravo', dash: true }, { id: 'p', label: 'planlanan', planned: true }]);
  assert.match(html, /data-series="b".*stroke-dasharray="5 3"/);
  assert.match(html, /data-series="p".*stroke-dasharray="2 4"/);
});

test('end labels that would overlap are pushed apart', () => {
  const svg = lineChart({
    series: ['a', 'b', 'c', 'd', 'e'].map((id, i) => ({ id, label: id, short: `Ad ${id}`, points: [{ x: 1, y: 50 }, { x: 5, y: 60 + i * 0.5 }] })),
    weeks: 12,
  });
  const ys = [...svg.matchAll(/class="vf-end-label"[^>]* y="([\d.]+)"/g)].map((m) => Number(m[1])).sort((a, b) => a - b);
  assert.equal(ys.length, 5);
  for (let i = 1; i < ys.length; i++) assert.ok(ys[i] - ys[i - 1] >= 14.9, `gap ${ys[i] - ys[i - 1]}`);
});

test('planned points are hollow on a dotted stretch and alone do not count as data', () => {
  const pts = [{ x: 4, y: 55, logged: true }, { x: 5, y: 60, logged: true }, { x: 6, y: 55, logged: false }];
  const svg = lineChart({ series: [{ id: 'x', label: 'X', points: pts }], weeks: 12 });
  assert.equal(count(svg, /class="vf-dot"/g), 2);
  assert.equal(count(svg, /class="vf-dot vf-dot--planned"/g), 1);
  assert.equal(count(svg, /class="vf-line"/g), 1);
  assert.equal(count(svg, /class="vf-line vf-line--planned"[^>]*stroke-dasharray="2 4"/g), 1);
  assert.match(svg, /H6: 55 kg \(planlanan\)/);
  const only = lineChart({ series: [{ id: 'x', label: 'X', points: [{ x: 1, y: 50, logged: false }] }], weeks: 12 });
  assert.match(only, /Henüz veri yok/);
  assert.equal(count(only, /vf-dot/g), 0);
});

test('a goal at the bottom of the data gets room above the baseline', () => {
  const svg = lineChart({ series: [{ id: 'bw', label: 'BW', points: [{ x: 1, y: 84 }, { x: 2, y: 82 }] }], goals: [{ y: 80 }], weeks: 12 });
  const goalY = Number(svg.match(/class="vf-goal" x1="[\d.]+" y1="([\d.]+)"/)[1]);
  const baseY = Number(svg.match(/class="vf-baseline" x1="[\d.]+" y1="([\d.]+)"/)[1]);
  assert.ok(baseY - goalY > 8, `goal ${goalY} vs baseline ${baseY}`);
});

test('mount writes chart markup as HTML and anything else as text', () => {
  const el = { innerHTML: '', textContent: '' };
  mount(el, legend(sample()));
  assert.match(el.innerHTML, /vf-legend/);
  const el2 = { innerHTML: '', textContent: '' };
  mount(el2, '<img src=x onerror=alert(1)>');
  assert.equal(el2.innerHTML, '');
  assert.equal(el2.textContent, '<img src=x onerror=alert(1)>');
  assert.equal(mount(null, '<svg></svg>'), null);
});

test('no em dash in the module source', () => {
  const src = readFileSync(new URL('../app/charts.js', import.meta.url), 'utf8');
  assert.ok(!src.includes(EM_DASH));
});
