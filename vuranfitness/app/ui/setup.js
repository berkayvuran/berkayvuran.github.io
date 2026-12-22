// #/setup: the Başlangıç sheet on first run. Grouped G1..G4, per slot: exercise, test set → live 1RM and start
// weight (editable). Nothing blocks: empty slots get their weight asked at their first set.

import { h } from '../components/dom.js';
import { numberField } from '../components/stepper.js';
import * as store from '../store.js';
import * as engine from '../engine.js';
import * as actions from '../actions.js';
import { t, fmtKg, fmtNum } from '../i18n.js';
import { exercisePicker, groupBadge, schemeChip, isDumbbell } from './common.js';

const GROUPS = ['G1', 'G2', 'G3', 'G4'];
let draft = null; // { programId, slots: { [code]: { exercise, custom, testW, testR, start, manual } } }
let focusCustom = null;

function initDraft(program) {
  if (draft && draft.programId === program.id) return;
  const slots = {};
  for (const s of program.config.slots) {
    slots[s.code] = {
      exercise: s.exercise,
      custom: !!(s.exercise && Array.isArray(s.options) && !s.options.includes(s.exercise)),
      testW: s.test?.weightKg ?? null,
      testR: s.test?.reps ?? null,
      start: s.startWeightManual ? s.startWeightKg : null,
      manual: !!s.startWeightManual,
    };
  }
  draft = { programId: program.id, slots };
}

function computed(slot, d) {
  const oneRM = engine.epley1RM(d.testW, d.testR);
  return { oneRM, start: engine.startWeight(oneRM, slot.startFactor) };
}

function startOf(slot, d) {
  return d.manual ? d.start : computed(slot, d).start;
}

/** Copy a test to other slots with the same exercise whose test is still empty. */
function prefillSame(code) {
  const src = draft.slots[code];
  if (src.testW === null || src.testR === null) return false;
  let changed = false;
  for (const [c, d] of Object.entries(draft.slots)) {
    if (c === code || d.exercise !== src.exercise) continue;
    if (d.testW === null && d.testR === null) {
      d.testW = src.testW;
      d.testR = src.testR;
      changed = true;
    }
  }
  return changed;
}

/** Take a test from another slot with the same exercise when this one is empty. */
function prefillFromOthers(code) {
  const d = draft.slots[code];
  if (d.testW !== null || d.testR !== null) return false;
  const other = Object.entries(draft.slots).find(([c, o]) => c !== code && o.exercise === d.exercise && o.testW !== null && o.testR !== null);
  if (!other) return false;
  d.testW = other[1].testW;
  d.testR = other[1].testR;
  return true;
}

export function title() {
  return t('setup.title');
}

export function chrome() {
  return 'focus';
}

function slotCard(slot, ctx) {
  const d = draft.slots[slot.code];
  const fk = `setup-${slot.code}`;
  const picker = exercisePicker({
    slot,
    value: d.exercise,
    custom: d.custom,
    fk,
    label: `${slot.code} ${t('setup.exercise')}`,
    onCustom: () => {
      d.custom = true;
      focusCustom = `${fk}:txt`;
      ctx.rerender();
    },
    onChange: (v, fromText) => {
      d.exercise = v;
      d.custom = !!fromText;
      prefillFromOthers(slot.code);
      ctx.rerender();
    },
  });

  const head = h(
    'div',
    { class: 'slot-card__head' },
    groupBadge(slot.group),
    h('span', { class: 'slot-card__code' }, slot.code),
    schemeChip(slot.scheme),
  );

  if (slot.bodyweight) {
    return h(
      'article',
      { class: 'card slot-card slot-card--bw', dataset: { group: slot.group, slot: slot.code } },
      head,
      picker,
      h('p', { class: 'slot-card__bw' }, t('setup.bodyweight')),
    );
  }

  const c = computed(slot, d);
  const oneRMText = h('span', { class: 'slot-card__1rm', 'aria-live': 'polite' });
  const paintCalc = () => {
    const cc = computed(slot, d);
    oneRMText.textContent = cc.oneRM === null ? t('setup.oneRMEmpty') : t('setup.oneRM', { v: fmtKg(engine.mround(cc.oneRM, 0.5)) });
    oneRMText.classList.toggle('is-empty', cc.oneRM === null);
    if (!d.manual) startField.input.value = cc.start === null ? '' : fmtNum(cc.start);
    card.classList.toggle('is-ready', startOf(slot, d) !== null);
    paintCount();
  };

  const testW = numberField({
    label: t('setup.testWeight'),
    value: d.testW,
    suffix: 'kg',
    hint: isDumbbell(d.exercise) ? t('workout.dumbbellHint') : null,
    fk: `${fk}:tw`,
    onInput: (v) => {
      d.testW = v;
      paintCalc();
    },
    onCommit: (v) => {
      d.testW = v;
      if (prefillSame(slot.code)) ctx.rerender();
      else paintCalc();
    },
  });
  const testR = numberField({
    label: t('setup.testReps'),
    value: d.testR,
    decimal: false,
    fk: `${fk}:tr`,
    onInput: (v) => {
      d.testR = v === null ? null : Math.round(v);
      paintCalc();
    },
    onCommit: (v) => {
      d.testR = v === null ? null : Math.round(v);
      if (prefillSame(slot.code)) ctx.rerender();
      else paintCalc();
    },
  });
  const startField = numberField({
    label: t('setup.start'),
    value: startOf(slot, d),
    suffix: 'kg',
    fk: `${fk}:sw`,
    className: 'field--start',
    onInput: (v) => {
      d.manual = true;
      d.start = v;
      manualBadge.hidden = false;
      card.classList.toggle('is-ready', v !== null);
      paintCount();
    },
    onCommit: (v) => {
      d.manual = true;
      d.start = v;
      manualBadge.hidden = false;
    },
  });
  const manualBadge = h(
    'button',
    {
      type: 'button',
      class: 'chip chip--manual',
      hidden: !d.manual,
      title: t('app.undo'),
      'aria-label': `${t('setup.manual')}, ${t('app.undo')}`,
      onclick: () => {
        d.manual = false;
        d.start = null;
        manualBadge.hidden = true;
        paintCalc();
      },
    },
    t('setup.manual'),
    ' ×',
  );

  const card = h(
    'article',
    { class: ['card', 'slot-card', c.start !== null || d.manual ? 'is-ready' : null], dataset: { group: slot.group, slot: slot.code } },
    head,
    picker,
    h('div', { class: 'slot-card__grid' }, testW, testR),
    h('div', { class: 'slot-card__calc' }, oneRMText, h('div', { class: 'slot-card__start' }, startField, manualBadge)),
  );
  paintCalc();
  return card;
}

let countEl = null;
function paintCount() {
  if (!countEl) return;
  const program = store.get().program;
  const weighted = program.config.slots.filter((s) => !s.bodyweight);
  const n = weighted.filter((s) => startOf(s, draft.slots[s.code]) !== null).length;
  countEl.textContent = t('setup.filled', { n, total: weighted.length });
}

function submit(ctx) {
  const program = store.get().program;
  const slots = program.config.slots.map((s) => {
    const d = draft.slots[s.code];
    const next = { ...s, exercise: d.exercise || s.exercise };
    if (s.bodyweight) return next;
    const start = startOf(s, d);
    return {
      ...next,
      test: { weightKg: d.testW, reps: d.testR },
      startWeightKg: start,
      startWeightManual: !!(d.manual && d.start !== null),
    };
  });
  actions.saveProgram({ ...program, config: { ...program.config, slots } });
  ctx.markSetupDone();
  draft = null;
  ctx.navigate('/home');
}

export function render(ctx) {
  const program = store.get().program;
  initDraft(program);
  countEl = h('p', { class: 'setup__count', 'aria-live': 'polite' });
  const sections = GROUPS.map((g) => {
    const slots = program.config.slots.filter((s) => s.group === g);
    if (!slots.length) return null;
    return h(
      'section',
      { class: 'setup__group', dataset: { group: g }, 'aria-labelledby': `setup-${g}` },
      h('h2', { class: 'setup__gtitle', id: `setup-${g}` }, h('span', { class: 'gbadge', dataset: { group: g } }, g), t(`group.${g}`)),
      h('div', { class: 'setup__grid' }, slots.map((s) => slotCard(s, ctx))),
    );
  });
  const el = h(
    'div',
    { class: 'setup' },
    h('p', { class: 'lead' }, t('setup.intro')),
    sections,
    h(
      'div',
      { class: 'setup__bar' },
      countEl,
      h('button', { type: 'button', class: 'btn btn--primary btn--lg', 'data-action': 'start-program', onclick: () => submit(ctx) }, t('setup.submit')),
    ),
  );
  paintCount();
  return el;
}

export function mounted(el) {
  if (focusCustom) {
    el.querySelector(`[data-fk="${CSS.escape(focusCustom)}"]`)?.focus();
    focusCustom = null;
  }
}
