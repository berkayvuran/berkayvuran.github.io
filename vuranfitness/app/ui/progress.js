// #/progress (Gelişim): chart 1 (G1 1RM + G2 weights by week, goals dashed), chart 2 (body weight), a card per
// G1 lift with its current 1RM, sparkline and goal delta, "Tüm hareketler" (weight by week for any slot) and
// the cycle table (week × workout). Charts are drawn after mount with the container's real width and redrawn
// (debounced) on resize.

import { h, debounce } from '../components/dom.js';
import { iconSvg } from '../components/icons.js';
import { lineChart, legend, sparkline, mount } from '../charts.js';
import * as store from '../store.js';
import { href } from '../router.js';
import { t, fmtKg, fmtDate, fmtDayMonth } from '../i18n.js';
import { section } from './common.js';

const ui = { slot: null };
let charts = []; // { el, draw }
let onResize = null;

export function title() {
  return t('progress.title');
}

/** The 1RM lines: the slots the engine charts (config.chart.oneRM, else every G1 slot), in series order. */
function g1Slots() {
  const slots = store.get().program?.config?.slots || [];
  const series = store.mainLiftSeries();
  const codes = series.length ? Object.keys(series[0].g1) : null;
  if (!codes) return slots.filter((s) => s.group === 'G1');
  return codes.map((c) => slots.find((s) => s.code === c)).filter(Boolean);
}

function mainSeries() {
  const series = store.mainLiftSeries();
  const slots = store.get().program.config.slots;
  const g1 = g1Slots();
  const g2codes = series.length ? Object.keys(series[0].g2Weights) : [];
  const out = [];
  for (const s of g1) {
    out.push({ id: s.code, label: t('progress.oneRMSeries', { name: s.exercise }), points: series.map((r) => ({ x: r.weekNo, y: r.g1[s.code] })) });
  }
  for (const code of g2codes) {
    const s = slots.find((x) => x.code === code);
    out.push({ id: code, label: s?.exercise || code, points: series.map((r) => ({ x: r.weekNo, y: r.g2Weights[code] })) });
  }
  return out.map((s, i) => ({ ...s, color: `var(--vf-series-${(i % 6) + 1})` }));
}

function chartCard({ id, titleText, sub, draw, legendSeries }) {
  const box = h('div', { class: 'chart', id, 'data-chart': id });
  charts.push({ el: box, draw });
  return h(
    'section',
    { class: 'card chart-card', 'aria-labelledby': `${id}-t` },
    h('div', { class: 'chart-card__head' }, h('h2', { class: 'chart-card__title', id: `${id}-t` }, titleText), sub ? h('p', { class: 'section__sub' }, sub) : null),
    box,
    legendSeries ? h('div', { class: 'chart-card__legend', html: legend(legendSeries) }) : null,
  );
}

function liftCards() {
  const series = store.mainLiftSeries();
  const goals = store.get().settings?.goals?.oneRM || {};
  return g1Slots().map((s, i) => {
    const values = series.map((r) => r.g1[s.code]);
    // Sparkline: from the first to the last logged week, so the trend fills the card.
    let lastIdx = values.length - 1;
    while (lastIdx > 0 && (values[lastIdx] === null || values[lastIdx] === undefined)) lastIdx--;
    const trend = values.slice(0, lastIdx + 1);
    const current = [...values].reverse().find((v) => v !== null && v !== undefined) ?? null;
    const goal = goals[s.code] ?? null;
    let deltaText = t('progress.noGoal');
    let deltaClass = 'is-none';
    if (goal !== null && current !== null) {
      const diff = Math.round((goal - current) * 100) / 100;
      if (diff > 0) {
        deltaText = t('progress.goalDelta', { v: fmtKg(diff) });
        deltaClass = 'is-below';
      } else if (diff === 0) {
        deltaText = t('progress.goalHit');
        deltaClass = 'is-hit';
      } else {
        deltaText = t('progress.goalReached', { v: fmtKg(-diff) });
        deltaClass = 'is-hit';
      }
    } else if (goal !== null) {
      deltaText = `${t('progress.goal')}: ${fmtKg(goal)}`;
    }
    const spark = h('div', { class: 'lift-card__spark', 'data-spark': s.code });
    charts.push({
      el: spark,
      draw: (w) => mount(spark, sparkline({ points: trend, width: w, height: 40, color: `var(--vf-series-${(i % 6) + 1})`, label: t('progress.oneRMSeries', { name: s.exercise }) })),
    });
    return h(
      'article',
      { class: 'card lift-card', dataset: { slot: s.code } },
      h('p', { class: 'lift-card__name' }, s.exercise),
      h('p', { class: 'lift-card__label' }, t('progress.current')),
      h('p', { class: 'lift-card__value' }, current === null ? h('span', { class: 'muted lift-card__empty' }, t('progress.noData')) : fmtKg(current)),
      spark,
      h('p', { class: ['lift-card__goal', deltaClass] }, deltaText),
    );
  });
}

function cycleTable() {
  const weeks = store.get().program.config.weeks || 12;
  const cell = (w, code) => {
    const state = store.workoutState(w, code);
    const row = store.workout(w, code);
    const date = fmtDate(row?.finished_at || row?.started_at);
    const short = fmtDayMonth(row?.finished_at || row?.started_at);
    if (state === 'done') return h('span', { class: 'ct ct--done', title: t('progress.cellDone', { date }) }, h('span', { html: iconSvg('check', 16), 'aria-hidden': 'true' }), h('span', { class: 'ct__date' }, short), h('span', { class: 'sr-only' }, t('home.stateDone')));
    if (state === 'skipped') return h('span', { class: 'ct ct--skipped', title: t('progress.cellSkipped', { date }) }, h('span', { html: iconSvg('skip', 16), 'aria-hidden': 'true' }), h('span', { class: 'ct__date' }, short), h('span', { class: 'sr-only' }, t('home.stateSkipped')));
    if (state === 'active') return h('span', { class: 'ct ct--active' }, t('home.stateActive'));
    return h('span', { class: 'ct ct--open' }, h('span', { class: 'sr-only' }, t('progress.cellOpen')), '·');
  };
  const pos = store.position();
  const rows = [];
  for (let w = 1; w <= weeks + 1; w++) {
    const rest = w > weeks;
    const codes = rest ? ['R1', 'R2', null] : ['A', 'B', 'C'];
    rows.push(
      h(
        'tr',
        { class: [pos?.weekNo === w && 'is-current'] },
        h('th', { scope: 'row' }, h('a', { href: href(`/week/${w}`), class: 'link' }, rest ? t('progress.restWeek') : t('week.title', { n: w }))),
        codes.map((c) => h('td', null, c ? cell(w, c) : '')),
      ),
    );
  }
  return h(
    'div',
    { class: 'tbl-wrap', tabindex: '0', role: 'region', 'aria-label': t('progress.cycleTitle') },
    h(
      'table',
      { class: 'tbl tbl--cycle' },
      h('thead', null, h('tr', null, h('th', { scope: 'col' }, t('progress.colWeek')), ['A', 'B', 'C'].map((c) => h('th', { scope: 'col' }, c)))),
      h('tbody', null, rows),
    ),
  );
}

/** The chart names weeks H1..Hn: call week n (the rest week) D on the axis and "Dinlenme haftası" in text. */
function restWeekLabel(el, n) {
  const svg = el?.querySelector('svg');
  if (!svg) return el;
  const tag = `H${n}`;
  for (const tx of svg.querySelectorAll('.vf-axis-x text')) if (tx.textContent === tag) tx.textContent = t('week.restShort');
  const re = new RegExp(`\\b${tag}\\b`, 'g');
  const aria = svg.getAttribute('aria-label');
  if (aria) svg.setAttribute('aria-label', aria.replace(re, t('week.restTitle')));
  for (const ti of svg.querySelectorAll('title')) {
    const next = ti.textContent.replace(re, t('week.restTitle'));
    if (next !== ti.textContent) ti.textContent = next;
  }
  return el;
}

export function render(ctx) {
  charts = [];
  const s = store.get();
  const program = s.program;
  const weeks = program.config.weeks || 12;
  const goals = s.settings?.goals || {};

  const series = mainSeries();
  const g1 = g1Slots();
  const mainGoals = g1
    .filter((sl) => goals.oneRM?.[sl.code] !== null && goals.oneRM?.[sl.code] !== undefined)
    .map((sl) => ({ label: t('progress.goalNamed', { name: sl.exercise }), y: goals.oneRM[sl.code], color: series.find((x) => x.id === sl.code)?.color }));
  const main = chartCard({
    id: 'chart-main',
    titleText: t('progress.mainChart'),
    sub: t('progress.mainChartSub'),
    legendSeries: series,
    draw: (w, el) => mount(el, lineChart({ series, weeks, width: w, height: w > 600 ? 300 : 240, yLabel: 'kg', goals: mainGoals, title: t('progress.mainChart') })),
  });

  const bw = store.bodyWeightSeries();
  const bwSeries = [{ id: 'bw', label: t('progress.bodyChart'), color: 'var(--vf-series-3)', points: bw.map((r) => ({ x: r.weekNo, y: r.weightKg })) }];
  const bwGoals = goals.bodyWeightKg !== null && goals.bodyWeightKg !== undefined ? [{ label: t('progress.goal'), y: goals.bodyWeightKg }] : [];
  const body = chartCard({
    id: 'chart-bw',
    titleText: t('progress.bodyChart'),
    sub: t('progress.bodyChartSub'),
    // Body weight is also entered in the rest week: it is the chart's last point, labelled D.
    draw: (w, el) => restWeekLabel(mount(el, lineChart({ series: bwSeries, weeks: weeks + 1, width: w, height: w > 600 ? 260 : 200, yLabel: 'kg', goals: bwGoals, title: t('progress.bodyChart') })), weeks + 1),
  });

  const slots = program.config.slots;
  if (!ui.slot || !slots.some((x) => x.code === ui.slot)) ui.slot = slots[0]?.code;
  const select = h(
    'select',
    {
      class: 'select__control',
      'aria-label': t('progress.allSelect'),
      dataset: { fk: 'progress-slot' },
      onchange: (e) => {
        ui.slot = e.target.value;
        ctx.rerender();
      },
    },
    slots.map((sl) => h('option', { value: sl.code, selected: sl.code === ui.slot }, `${sl.code} · ${sl.exercise}`)),
  );
  const exSlot = slots.find((x) => x.code === ui.slot);
  const exSeries = [{ id: ui.slot, label: exSlot?.exercise || '', color: 'var(--vf-series-1)', points: store.exerciseSeries(ui.slot).map((r) => ({ x: r.weekNo, y: r.weightKg })) }];
  const all = chartCard({
    id: 'chart-ex',
    titleText: t('progress.allTitle'),
    sub: t('progress.allSub'),
    draw: (w, el) => mount(el, lineChart({ series: exSeries, weeks, width: w, height: 220, yLabel: 'kg', title: exSlot?.exercise || '' })),
  });
  all.querySelector('.chart-card__head').appendChild(h('span', { class: 'select' }, select));

  return h(
    'div',
    { class: 'progress' },
    h('div', { class: 'lift-cards' }, liftCards()),
    h('div', { class: 'progress__charts' }, main, body),
    all,
    section({ title: t('progress.cycleTitle'), sub: t('progress.cycleSub'), id: 'cycle' }, h('div', { class: 'card card--flush' }, cycleTable())),
  );
}

function drawAll() {
  for (const c of charts) {
    if (!document.contains(c.el)) continue;
    const w = Math.floor(c.el.clientWidth) || 320;
    c.draw(w, c.el);
  }
}

export function mounted() {
  drawAll();
  if (!onResize) {
    onResize = debounce(drawAll, 150);
    window.addEventListener('resize', onResize);
  }
}

export function unmount(el, { leaving }) {
  if (leaving && onResize) {
    window.removeEventListener('resize', onResize);
    onResize = null;
  }
}
