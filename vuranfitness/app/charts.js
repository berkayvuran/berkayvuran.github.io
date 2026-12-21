// vuranfitness charts: pure functions that return SVG / HTML strings (no DOM, testable in Node),
// plus one tiny DOM helper, mount(). No chart library. Colours only via var(--vf-...) tokens.
//
// Marks follow the dataviz method: 2px round lines, dots r=4 with a 2px surface ring, solid hairline
// grid, reference (goal) lines 1.5px dashed 6/4, text always in text tokens (never the series colour).
//
// Sizing: the SVG uses a viewBox and width="100%", so it scales with its container. For text to stay at
// its true pixel size (11 to 12 px), pass the container's real width, e.g. lineChart({ width: el.clientWidth }).
// The default viewBox width is 360 (a 375 px phone with a little padding).

const TOKEN_RE = /^var\(--vf-[a-z0-9-]+\)$/;
const SERIES_TOKENS = 6;
const FONT_TICK = 11;
const FONT_LABEL = 12;
const CHAR_W = 0.6; // rough average glyph width as a fraction of font size (system sans, digits)
const LABEL_GAP = 15; // minimum vertical distance between two end labels
const SERIES_DASH = '7 4'; // a dashed series (goal lines use 6 4)
const PLANNED_DASH = '2 4'; // the stretch towards a planned point
const PLANNED_TEXT = 'planlanan';
const EMPTY_TEXT = 'Henüz veri yok';
const DEFAULT_GOAL_LABEL = 'Hedef';

/**
 * Escapes a value for use inside markup text or a double-quoted attribute.
 * @param {unknown} v
 * @returns {string}
 */
function esc(v) {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** @param {unknown} v @returns {v is number} */
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

/** Rounds to 2 decimals for SVG coordinates (keeps the markup short and NaN free). */
const r2 = (n) => (isNum(n) ? Math.round(n * 100) / 100 : 0);

/**
 * Returns the colour if it is a var(--vf-...) token, else the series token for the given index.
 * @param {unknown} color
 * @param {number} index
 */
function safeColor(color, index) {
  if (typeof color === 'string' && TOKEN_RE.test(color.trim())) return color.trim();
  return `var(--vf-series-${(Math.abs(index) % SERIES_TOKENS) + 1})`;
}

/**
 * Formats a number the Turkish way: decimal comma, no trailing ",0", at most 2 decimals.
 * @param {number|null|undefined} n
 * @param {string} [unit='kg'] unit appended after a space; pass '' for the bare number
 * @returns {string} e.g. formatKg(42.5) === "42,5 kg", formatKg(40) === "40 kg", formatKg(null) === "-"
 */
export function formatKg(n, unit = 'kg') {
  if (!isNum(n)) return '-';
  let s = (Math.round(n * 100) / 100).toFixed(2);
  s = s.replace(/\.?0+$/, '');
  if (s === '-0') s = '0';
  s = s.replace('.', ',');
  return unit ? `${s} ${unit}` : s;
}

/**
 * Readable axis scale. Picks the smallest step from 2.5, 5, 10, 20, 25, 50 (then 100, 200, 250, 500, ...)
 * so that the domain [min, max] fits in at most (ticks - 1) intervals; bounds snap to multiples of the step.
 * Never throws: non-finite input falls back to 0..100, min === max is widened around the value.
 * @param {number} min
 * @param {number} max
 * @param {number} [ticks=5] the most tick marks wanted (including both ends), at least 2
 * @returns {{ min: number, max: number, step: number, ticks: number[] }}
 */
export function niceScale(min, max, ticks = 5) {
  let lo = isNum(min) ? min : NaN;
  let hi = isNum(max) ? max : NaN;
  if (!isNum(lo) && !isNum(hi)) { lo = 0; hi = 100; }
  else if (!isNum(lo)) lo = hi;
  else if (!isNum(hi)) hi = lo;
  if (lo > hi) [lo, hi] = [hi, lo];
  const intervals = Math.max(1, Math.floor(isNum(ticks) ? ticks : 5) - 1);
  if (lo === hi) { lo -= 1.25; hi += 1.25; }

  const bases = [2.5, 5, 10, 20, 25, 50];
  let step = bases[bases.length - 1];
  outer: for (let mag = 1; mag <= 1e9; mag *= 10) {
    for (const b of bases) {
      if (mag > 1 && b < 10) continue; // 25, 50 are covered by the next magnitude's 2.5, 5 ×10
      const s = b * mag;
      const n = Math.ceil(hi / s - 1e-9) - Math.floor(lo / s + 1e-9);
      if (n <= intervals) { step = s; break outer; }
    }
  }
  const nMin = Math.floor(lo / step + 1e-9) * step;
  let nMax = Math.ceil(hi / step - 1e-9) * step;
  if (nMax === nMin) nMax = nMin + step;
  const out = [];
  for (let v = nMin; v <= nMax + step / 1000; v += step) out.push(Math.round(v * 1000) / 1000);
  return { min: nMin, max: nMax, step, ticks: out };
}

/** Estimated rendered width of a text at a font size. */
const textW = (s, size) => String(s).length * size * CHAR_W;

/**
 * Pushes labels apart vertically (only labels whose x ranges are close interact), inside [top, bottom].
 * @param {{ x: number, y: number, ty?: number }[]} labels mutated: ty = placed y
 * @param {number} top
 * @param {number} bottom
 * @param {number} [reach=44] labels closer than this sideways can overlap
 */
function spreadLabels(labels, top, bottom, reach = 44) {
  const sorted = [...labels].sort((a, b) => a.y - b.y);
  const near = (a, b) => Math.abs(a.x - b.x) < reach;
  for (const l of sorted) l.ty = Math.min(Math.max(l.y, top), bottom);
  for (let i = 0; i < sorted.length; i++) {
    for (let j = 0; j < i; j++) {
      const a = sorted[j];
      const b = sorted[i];
      if (near(a, b) && b.ty - a.ty < LABEL_GAP) b.ty = a.ty + LABEL_GAP;
    }
  }
  for (let i = sorted.length - 1; i >= 0; i--) {
    const b = sorted[i];
    if (b.ty > bottom) b.ty = bottom;
    for (let j = i + 1; j < sorted.length; j++) {
      const c = sorted[j];
      if (near(b, c) && c.ty - b.ty < LABEL_GAP) b.ty = c.ty - LABEL_GAP;
    }
  }
}

/**
 * Splits points into contiguous runs; a null / non-finite y breaks the line.
 * @param {{ x: number, y: number|null }[]} points sorted by x
 * @returns {{ x: number, y: number }[][]}
 */
function segments(points) {
  const runs = [];
  let cur = [];
  for (const p of points) {
    if (isNum(p.y)) cur.push(p);
    else if (cur.length) { runs.push(cur); cur = []; }
  }
  if (cur.length) runs.push(cur);
  return runs;
}

/**
 * Normalises a series' points: drops entries without a finite x, sorts by x, maps bad y to null.
 * @param {unknown} pts
 * @param {number} weeks
 */
function cleanPoints(pts, weeks) {
  if (!Array.isArray(pts)) return [];
  return pts
    .filter((p) => p && isNum(p.x) && p.x >= 1 && p.x <= weeks)
    .map((p) => ({ x: p.x, y: isNum(p.y) ? p.y : null, planned: p.logged === false }))
    .sort((a, b) => a.x - b.x);
}

/**
 * Splits one contiguous run into pieces of the same style: a stretch that touches a planned point is drawn
 * dashed ("planned"), the rest solid. Consecutive pieces share their joining point.
 * @param {{ x: number, y: number, planned: boolean }[]} run at least two points
 * @returns {{ planned: boolean, pts: { x: number, y: number }[] }[]}
 */
function styledPieces(run) {
  const out = [];
  for (let i = 1; i < run.length; i++) {
    const planned = run[i - 1].planned || run[i].planned;
    const last = out[out.length - 1];
    if (last && last.planned === planned) last.pts.push(run[i]);
    else out.push({ planned, pts: [run[i - 1], run[i]] });
  }
  return out;
}

/**
 * @typedef {{ x: number, y: number|null, logged?: boolean }} ChartPoint  logged === false: a planned value
 *   (hollow dot on a dashed stretch); planned points alone do not count as data
 * @typedef {{ id: string, label: string, short?: string, color?: string, dash?: boolean, points: ChartPoint[] }} ChartSeries
 *   short: name put in front of the end label; dash: draw the whole line dashed (e.g. working weights next to 1RM lines)
 * @typedef {{ label?: string, y: number, color?: string }} ChartGoal
 */

/**
 * Weekly line chart as an SVG string. X axis = weeks 1..weeks labelled "H1".."Hn"; Y axis = readable kg
 * ticks (niceScale over data and goals, zero not forced). Nulls break a line into gaps; every logged point
 * gets a dot (class "vf-dot", with data-series / data-x / data-y and a <title> tooltip) and a 24px
 * transparent hit circle (class "vf-hit", same data attributes); the last point of each series gets its
 * value label. Goals are dashed horizontal lines with a name + number label. Never throws: with no data it
 * renders the empty frame and "Henüz veri yok".
 * @param {object} opts
 * @param {ChartSeries[]} [opts.series]
 * @param {number} [opts.weeks=12] total weeks on the x axis
 * @param {number} [opts.width=360] viewBox width; pass the container width so text stays 11 to 12 px
 * @param {number} [opts.height=220] viewBox height
 * @param {string} [opts.yLabel] short axis caption drawn top left, e.g. "kg"
 * @param {ChartGoal[]} [opts.goals]
 * @param {string} [opts.unit='kg'] unit for titles and the accessible description
 * @param {string} [opts.title] accessible title; defaults to yLabel or "Grafik"
 * @returns {string}
 */
export function lineChart({
  series = [],
  weeks = 12,
  width = 360,
  height = 220,
  yLabel = '',
  goals = [],
  unit = 'kg',
  title = '',
} = {}) {
  const W = Math.max(240, isNum(width) ? width : 360);
  const H = Math.max(140, isNum(height) ? height : 220);
  const nWeeks = Math.max(1, Math.round(isNum(weeks) ? weeks : 12));
  const list = (Array.isArray(series) ? series : []).filter(Boolean).map((s, i) => ({
    id: String(s.id ?? `s${i + 1}`),
    label: String(s.label ?? s.id ?? ''),
    short: s.short ? String(s.short) : '',
    dash: s.dash === true,
    color: safeColor(s.color, i),
    points: cleanPoints(s.points, nWeeks),
  }));
  // A goal is a reference line: secondary text ink unless an explicit token colour is given.
  const goalList = (Array.isArray(goals) ? goals : [])
    .filter((g) => g && isNum(g.y))
    .map((g) => ({
      label: String(g.label ?? DEFAULT_GOAL_LABEL),
      y: g.y,
      color: typeof g.color === 'string' && TOKEN_RE.test(g.color.trim()) ? g.color.trim() : 'var(--vf-text-2)',
    }));

  // Only logged values are data: a chart of planned values alone is still empty.
  const hasData = list.some((s) => s.points.some((p) => isNum(p.y) && !p.planned));
  const values = hasData ? list.flatMap((s) => s.points.filter((p) => isNum(p.y)).map((p) => p.y)) : [];
  const domain = [...values, ...goalList.map((g) => g.y)];
  let scale = domain.length
    ? niceScale(Math.min(...domain), Math.max(...domain), 5)
    : niceScale(0, 100, 5);
  // A goal exactly on the lowest tick would be drawn on top of the baseline: give it half a step of room.
  if (goalList.some((g) => g.y <= scale.min + 1e-9)) {
    scale = niceScale(Math.min(...domain) - scale.step / 2, Math.max(...domain), 5);
  }

  // Gutters: left from the longest tick label, right from the longest end label ("Name 62,5").
  const tickTexts = scale.ticks.map((t) => formatKg(t, ''));
  const left = Math.ceil(Math.max(...tickTexts.map((t) => textW(t, FONT_TICK)), 14)) + 10;
  const lastOf = (s) => [...s.points].reverse().find((p) => isNum(p.y));
  const endTexts = list.map((s) => {
    const last = lastOf(s);
    return last ? `${s.short ? `${s.short} ` : ''}${formatKg(last.y, '')}` : '';
  });
  // The labels sit right of each series' last point: reserve only what overflows a plot that reaches the edge
  // (lines that stop mid-cycle need no gutter at all).
  let right = 12;
  for (let pass = 0; hasData && pass < 4; pass++) {
    const plotW0 = Math.max(1, W - right - left);
    let grow = 0;
    list.forEach((s, i) => {
      const last = lastOf(s);
      if (!last) return;
      const x0 = nWeeks === 1 ? left + plotW0 / 2 : left + ((last.x - 1) / (nWeeks - 1)) * plotW0;
      grow = Math.max(grow, x0 + 9 + textW(endTexts[i], FONT_LABEL) + 4 - W);
    });
    if (grow <= 0.5) break;
    right += Math.ceil(grow);
  }
  const top = 24;
  const bottom = 26;
  const plotL = left;
  const plotR = W - right;
  const plotT = top;
  const plotB = H - bottom;
  const plotW = Math.max(1, plotR - plotL);
  const plotH = Math.max(1, plotB - plotT);

  const sx = (x) => (nWeeks === 1 ? plotL + plotW / 2 : plotL + ((x - 1) / (nWeeks - 1)) * plotW);
  const sy = (y) => plotB - ((y - scale.min) / (scale.max - scale.min)) * plotH;

  const chartTitle = title || yLabel || 'Grafik';
  const desc = hasData
    ? list
        .map((s) => {
          const last = lastOf(s);
          if (!last) return `${s.label}: veri yok`;
          return `${s.label}: H${last.x} ${formatKg(last.y, unit)}${last.planned ? ` (${PLANNED_TEXT})` : ''}`;
        })
        .join('; ')
    : EMPTY_TEXT;
  const goalDesc = goalList.length
    ? `. ${goalList.map((g) => `${g.label} ${formatKg(g.y, unit)}`).join('; ')}`
    : '';
  const aria = `${chartTitle}. ${desc}${goalDesc}`;

  const out = [];
  out.push(
    `<svg class="vf-chart" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${r2(W)} ${r2(H)}" width="100%" ` +
      `preserveAspectRatio="xMidYMid meet" role="img" aria-label="${esc(aria)}" ` +
      `font-family="var(--vf-font)" style="display:block;height:auto;overflow:visible">`,
  );
  out.push(`<title>${esc(chartTitle)}</title>`);

  // Grid (solid hairlines) and y tick labels.
  out.push(`<g class="vf-grid" stroke="var(--vf-grid)" stroke-width="1" shape-rendering="crispEdges">`);
  for (const t of scale.ticks) {
    const y = r2(sy(t));
    out.push(`<line x1="${r2(plotL)}" y1="${y}" x2="${r2(plotR)}" y2="${y}"/>`);
  }
  out.push(`</g>`);
  out.push(`<g class="vf-axis-y" fill="var(--vf-text-2)" font-size="${FONT_TICK}" text-anchor="end">`);
  scale.ticks.forEach((t, i) => {
    out.push(`<text x="${r2(plotL - 6)}" y="${r2(sy(t) + 4)}">${esc(tickTexts[i])}</text>`);
  });
  out.push(`</g>`);
  if (yLabel) {
    out.push(
      `<text class="vf-axis-title" x="${r2(plotL - 6)}" y="12" fill="var(--vf-text-2)" font-size="${FONT_TICK}" ` +
        `text-anchor="end">${esc(yLabel)}</text>`,
    );
  }
  // Baseline.
  out.push(
    `<line class="vf-baseline" x1="${r2(plotL)}" y1="${r2(plotB)}" x2="${r2(plotR)}" y2="${r2(plotB)}" ` +
      `stroke="var(--vf-border-strong)" stroke-width="1" shape-rendering="crispEdges"/>`,
  );

  // X labels, thinned when weeks are too close for "H10".
  const spacing = nWeeks === 1 ? plotW : plotW / (nWeeks - 1);
  const need = textW(`H${nWeeks}`, FONT_TICK) + 6;
  const step = [1, 2, 3, 4, 6, 12, 24, 52].find((s) => s * spacing >= need) ?? Math.ceil(need / spacing);
  out.push(`<g class="vf-axis-x" fill="var(--vf-text-2)" font-size="${FONT_TICK}" text-anchor="middle">`);
  for (let w = 1; w <= nWeeks; w += step) {
    out.push(`<text x="${r2(sx(w))}" y="${r2(plotB + 17)}">H${w}</text>`);
  }
  out.push(`</g>`);

  // Goals: under the data lines, full plot width, dashed, label inside the plot above the line.
  if (goalList.length) {
    out.push(`<g class="vf-goals">`);
    const goalLabels = goalList.map((g) => ({ x: plotR - 4, y: sy(g.y) - 5, g }));
    spreadLabels(goalLabels, plotT + 9, plotB - 3);
    for (const { g, ty } of goalLabels) {
      const y = r2(sy(g.y));
      out.push(
        `<line class="vf-goal" x1="${r2(plotL)}" y1="${y}" x2="${r2(plotR)}" y2="${y}" stroke="${g.color}" ` +
          `stroke-width="1.5" stroke-dasharray="6 4"/>`,
      );
      out.push(
        `<text class="vf-goal-label" x="${r2(plotR - 4)}" y="${r2(ty)}" fill="var(--vf-text-2)" ` +
          `font-size="${FONT_TICK}" text-anchor="end" stroke="var(--vf-surface)" stroke-width="3" ` +
          `paint-order="stroke" stroke-linejoin="round">${esc(g.label)} ${esc(formatKg(g.y, ''))}</text>`,
      );
    }
    out.push(`</g>`);
  }

  if (!hasData) {
    out.push(
      `<text class="vf-empty" x="${r2(plotL + plotW / 2)}" y="${r2(plotT + plotH / 2 + 4)}" ` +
        `fill="var(--vf-text-2)" font-size="${FONT_LABEL}" text-anchor="middle" stroke="var(--vf-surface)" ` +
        `stroke-width="8" paint-order="stroke" stroke-linejoin="round">${EMPTY_TEXT}</text>`,
    );
    out.push(`</svg>`);
    return out.join('');
  }

  // Lines: one path per contiguous run of at least two points. A dashed series is dashed throughout; in a solid
  // series only the stretches that reach a planned point are dashed.
  out.push(`<g class="vf-lines" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">`);
  const pathD = (pts) => pts.map((p, i) => `${i ? 'L' : 'M'}${r2(sx(p.x))} ${r2(sy(p.y))}`).join('');
  for (const s of list) {
    for (const run of segments(s.points)) {
      if (run.length < 2) continue;
      if (s.dash || !run.some((p) => p.planned)) {
        const dash = s.dash ? ` stroke-dasharray="${SERIES_DASH}"` : '';
        out.push(`<path class="vf-line" data-series="${esc(s.id)}" stroke="${s.color}"${dash} d="${pathD(run)}"/>`);
        continue;
      }
      for (const piece of styledPieces(run)) {
        const cls = piece.planned ? 'vf-line vf-line--planned' : 'vf-line';
        const dash = piece.planned ? ` stroke-dasharray="${PLANNED_DASH}"` : '';
        out.push(`<path class="${cls}" data-series="${esc(s.id)}" stroke="${s.color}"${dash} d="${pathD(piece.pts)}"/>`);
      }
    }
  }
  out.push(`</g>`);

  // Dots with a surface ring, a bigger transparent hit area and a native tooltip. Planned points are hollow.
  out.push(`<g class="vf-points">`);
  for (const s of list) {
    for (const p of s.points) {
      if (!isNum(p.y)) continue;
      const cx = r2(sx(p.x));
      const cy = r2(sy(p.y));
      const data = `data-series="${esc(s.id)}" data-x="${p.x}" data-y="${r2(p.y)}"`;
      const dot = p.planned
        ? `<circle class="vf-dot vf-dot--planned" ${data} cx="${cx}" cy="${cy}" r="3.5" fill="var(--vf-surface)" ` +
          `stroke="${s.color}" stroke-width="2"/>`
        : `<circle class="vf-dot" ${data} cx="${cx}" cy="${cy}" r="4" fill="${s.color}" ` +
          `stroke="var(--vf-surface)" stroke-width="2"/>`;
      const tip = `${esc(s.label)}, H${p.x}: ${esc(formatKg(p.y, unit))}${p.planned ? ` (${PLANNED_TEXT})` : ''}`;
      out.push(
        `<g class="vf-pt"><circle class="vf-hit" ${data} cx="${cx}" cy="${cy}" r="12" fill="transparent"/>` +
          `${dot}<title>${tip}</title></g>`,
      );
    }
  }
  out.push(`</g>`);

  // End labels: "Name value" at the last point, pushed apart (only labels that overlap sideways interact) with
  // a leader line when displaced.
  const ends = [];
  list.forEach((s, i) => {
    const last = lastOf(s);
    if (last) ends.push({ s, x: sx(last.x), y: sy(last.y), v: last.y, planned: last.planned, w: textW(endTexts[i], FONT_LABEL) });
  });
  const reach = Math.max(44, ...ends.map((e) => e.w + 8));
  spreadLabels(ends, plotT, plotB + 8, reach);
  out.push(`<g class="vf-end-labels" fill="var(--vf-text)" font-size="${FONT_LABEL}" font-weight="600">`);
  for (const e of ends) {
    const lx = e.x + 8;
    if (Math.abs(e.ty - e.y) > 3) {
      out.push(
        `<line class="vf-leader" x1="${r2(e.x + 5)}" y1="${r2(e.y)}" x2="${r2(lx - 1)}" y2="${r2(e.ty)}" ` +
          `stroke="var(--vf-text-3)" stroke-width="1"/>`,
      );
    }
    const name = e.s.short ? `<tspan class="vf-end-name" fill="var(--vf-text-2)" font-weight="500">${esc(e.s.short)}</tspan> ` : '';
    const ink = e.planned ? ' fill="var(--vf-text-2)"' : '';
    out.push(
      `<text class="vf-end-label" data-series="${esc(e.s.id)}"${ink} x="${r2(lx + 1)}" y="${r2(e.ty + 4)}">` +
        `${name}${esc(formatKg(e.v, ''))}</text>`,
    );
  }
  out.push(`</g>`);
  out.push(`</svg>`);
  return out.join('');
}

/**
 * Legend as HTML: <ul class="vf-legend"> with one <li class="vf-legend__item" data-series> per series,
 * each a small line key in the series colour (inline SVG) and the label in text ink.
 * Style hooks for the UI: .vf-legend, .vf-legend__item, .vf-legend__key, .vf-legend__label.
 * @param {ChartSeries[]} series
 * @returns {string}
 */
export function legend(series) {
  const list = Array.isArray(series) ? series.filter(Boolean) : [];
  const items = list.map((s, i) => {
    const color = safeColor(s.color, i);
    // dash: a dashed series; planned: the key of planned values (dotted stretch, hollow dot).
    const dash = s.planned ? ` stroke-dasharray="${PLANNED_DASH}"` : s.dash ? ' stroke-dasharray="5 3"' : '';
    const dot = s.planned
      ? `<circle cx="11" cy="5" r="3" fill="var(--vf-surface)" stroke="${color}" stroke-width="1.5"/>`
      : `<circle cx="11" cy="5" r="3" fill="${color}"/>`;
    return (
      `<li class="vf-legend__item" data-series="${esc(s.id ?? `s${i + 1}`)}">` +
      `<svg class="vf-legend__key" width="22" height="10" viewBox="0 0 22 10" aria-hidden="true" focusable="false">` +
      `<line x1="1" y1="5" x2="21" y2="5" stroke="${color}" stroke-width="2" stroke-linecap="${s.dash || s.planned ? 'butt' : 'round'}"${dash}/>` +
      `${dot}</svg>` +
      `<span class="vf-legend__label">${esc(s.label ?? s.id ?? '')}</span></li>`
    );
  });
  return `<ul class="vf-legend">${items.join('')}</ul>`;
}

/**
 * Small trend line for cards: no axes, no text; nulls break the line, the last point gets a dot.
 * Like lineChart it scales with its container (width="100%"), so pass the container's width to keep the
 * 2px stroke and the 4px dot at their true size.
 * @param {object} opts
 * @param {(number|null|{x:number,y:number|null})[]} [opts.points] numbers (x = index + 1) or {x, y}
 * @param {number} [opts.width=120]
 * @param {number} [opts.height=36]
 * @param {string} [opts.color='var(--vf-series-1)']
 * @param {string} [opts.label] accessible name; defaults to "Eğilim" with first and last values
 * @returns {string}
 */
export function sparkline({ points = [], width = 120, height = 36, color, label = '' } = {}) {
  const W = Math.max(24, isNum(width) ? width : 120);
  const H = Math.max(12, isNum(height) ? height : 36);
  const c = safeColor(color ?? 'var(--vf-series-1)', 0);
  const pts = (Array.isArray(points) ? points : [])
    .map((p, i) => (p !== null && typeof p === 'object' ? { x: p.x, y: p.y } : { x: i + 1, y: p }))
    .filter((p) => isNum(p.x))
    .map((p) => ({ x: p.x, y: isNum(p.y) ? p.y : null }))
    .sort((a, b) => a.x - b.x);
  const vals = pts.filter((p) => isNum(p.y));
  const pad = 6;
  const head =
    `<svg class="vf-sparkline" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${r2(W)} ${r2(H)}" width="100%" ` +
    `preserveAspectRatio="xMidYMid meet" role="img"`;
  if (!vals.length) {
    return (
      `${head} aria-label="${esc(label || EMPTY_TEXT)}" style="display:block;height:auto">` +
      `<line x1="${pad}" y1="${r2(H / 2)}" x2="${r2(W - pad)}" y2="${r2(H / 2)}" stroke="var(--vf-grid)" ` +
      `stroke-width="1"/></svg>`
    );
  }
  const xs = pts.map((p) => p.x);
  const xMin = Math.min(...xs);
  const xMax = Math.max(...xs);
  let yMin = Math.min(...vals.map((p) => p.y));
  let yMax = Math.max(...vals.map((p) => p.y));
  if (yMin === yMax) { yMin -= 1; yMax += 1; }
  const sx = (x) => (xMax === xMin ? W / 2 : pad + ((x - xMin) / (xMax - xMin)) * (W - 2 * pad));
  const sy = (y) => H - pad - ((y - yMin) / (yMax - yMin)) * (H - 2 * pad);
  const first = vals[0];
  const last = vals[vals.length - 1];
  const name = label || `Eğilim: ${formatKg(first.y)} → ${formatKg(last.y)}`;
  const paths = segments(pts)
    .filter((run) => run.length > 1)
    .map((run) => `<path d="${run.map((p, i) => `${i ? 'L' : 'M'}${r2(sx(p.x))} ${r2(sy(p.y))}`).join('')}"/>`)
    .join('');
  return (
    `${head} aria-label="${esc(name)}" style="display:block;height:auto;overflow:visible">` +
    `<g fill="none" stroke="${c}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${paths}</g>` +
    `<circle class="vf-dot" cx="${r2(sx(last.x))}" cy="${r2(sy(last.y))}" r="4" fill="${c}" ` +
    `stroke="var(--vf-surface)" stroke-width="2"/></svg>`
  );
}

/**
 * The only DOM-touching helper: puts markup produced by this module into an element.
 * Markup from lineChart / legend / sparkline is already escaped; anything that does not look like
 * one of them (does not start with <svg or <ul) is written as plain text instead of HTML.
 * @param {Element|null|undefined} el
 * @param {string} markup
 * @returns {Element|null|undefined} the element
 */
export function mount(el, markup) {
  if (!el) return el;
  const s = String(markup ?? '').trim();
  if (/^<(svg|ul)[\s>]/i.test(s)) el.innerHTML = s;
  else el.textContent = s;
  return el;
}
