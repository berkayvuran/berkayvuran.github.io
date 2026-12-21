// #/program: the Başlangıç sheet, always editable. Table on desktop, cards on the phone.
// "Sonraki antrenman" edits the planned weight of the slot's next open workout: the current week when the
// slot's workout is still open this week, else the next week. It is stored as a weight override for that
// week and can be undone (the override row is removed).

import { h } from '../components/dom.js';
import { iconSvg } from '../components/icons.js';
import { numberField } from '../components/stepper.js';
import { confirmDialog } from '../components/sheet.js';
import { toast } from '../components/toast.js';
import { table } from '../components/table.js';
import { segmented } from '../components/segmented.js';
import * as store from '../store.js';
import * as engine from '../engine.js';
import * as actions from '../actions.js';
import { href } from '../router.js';
import { t, fmtKg, fmtNum } from '../i18n.js';
import { exercisePicker, groupBadge, schemeChip, rpeBadge, section } from './common.js';
import { clearDraftWeight } from './workout.js';

const ui = { custom: {} };
const WORKOUTS = ['A', 'B', 'C'];

const isWide = () => window.matchMedia('(min-width: 900px)').matches;

export function title() {
  return t('program.title');
}

/** Week whose planned weight "Sonraki antrenman" shows for a slot, or null (rest week / cycle over). */
export function nextWeekFor(slot) {
  const pos = store.position();
  if (!pos || pos.isRestWeek) return null;
  // The current week only while that workout is still open AND this slot has no logged set yet; once a set is
  // logged the week's weight is fixed by the log, so the override targets the next week.
  const openNow = pos.pending.includes(slot.workout) && !store.setsFor(pos.weekNo, slot.workout, slot.code).length;
  const wk = openNow ? pos.weekNo : pos.weekNo + 1;
  return wk <= pos.weeks ? wk : null;
}

function overrideFor(weekNo, code) {
  return store.get().overrides.find((o) => o.week_no === weekNo && o.slot_code === code) || null;
}

function editTest(slot, patch) {
  const test = { ...(slot.test || { weightKg: null, reps: null }), ...patch };
  const next = { test };
  if (!slot.startWeightManual) next.startWeightKg = engine.startWeight(engine.epley1RM(test.weightKg, test.reps), slot.startFactor);
  actions.updateSlot(slot.code, next);
}

function cells(slot, ctx) {
  const fk = `prog-${slot.code}`;
  const name = slot.exercise;
  const picker = exercisePicker({
    slot,
    value: slot.exercise,
    custom: ui.custom[slot.code],
    fk,
    label: t('program.slotLabel', { code: slot.code }),
    onCustom: () => {
      ui.custom[slot.code] = true;
      ctx.rerender();
    },
    onChange: (v, fromText) => {
      ui.custom[slot.code] = !!fromText;
      actions.updateSlot(slot.code, { exercise: v });
    },
  });
  if (slot.bodyweight) {
    const bw = h('span', { class: 'muted' }, t('program.bodyweight'));
    return { group: groupBadge(slot.group), exercise: picker, testW: bw, testR: '', oneRM: '', start: '', next: '', inc: '', scheme: schemeChip(slot.scheme), rpe: rpeBadge(slot.rpe) || '' };
  }
  const oneRM = engine.epley1RM(slot.test?.weightKg, slot.test?.reps);
  const testW = numberField({
    ariaLabel: t('program.testWeightLabel', { name }),
    value: slot.test?.weightKg ?? null,
    suffix: 'kg',
    fk: `${fk}:tw`,
    className: 'input--cell',
    onCommit: (v) => editTest(slot, { weightKg: v }),
  });
  const testR = numberField({
    ariaLabel: t('program.testRepsLabel', { name }),
    value: slot.test?.reps ?? null,
    decimal: false,
    fk: `${fk}:tr`,
    className: 'input--cell input--narrow',
    onCommit: (v) => editTest(slot, { reps: v === null ? null : Math.round(v) }),
  });
  const start = numberField({
    ariaLabel: t('program.startLabel', { name }),
    value: slot.startWeightKg ?? null,
    suffix: 'kg',
    fk: `${fk}:sw`,
    className: 'input--cell',
    onCommit: (v) => actions.updateSlot(slot.code, { startWeightKg: v, startWeightManual: v !== null }),
  });

  const wk = nextWeekFor(slot);
  let next = h('span', { class: 'muted' }, '-');
  if (wk !== null) {
    const ov = overrideFor(wk, slot.code);
    const planned = store.plannedWeight(slot.code, wk);
    const input = numberField({
      ariaLabel: t('program.nextLabel', { name }),
      value: planned,
      suffix: 'kg',
      fk: `${fk}:nx`,
      className: ['input--cell', ov && 'input--override'].filter(Boolean).join(' '),
      onCommit: (v) => {
        if (v === null) {
          if (ov) actions.removeOverride(wk, slot.code);
          return;
        }
        actions.setOverride(wk, slot.code, v);
        clearDraftWeight(wk, slot.code);
        toast(t('program.overrideSaved', { name, n: wk, v: fmtKg(v) }), {
          kind: 'success',
          action: { label: t('app.undo'), onClick: () => actions.removeOverride(wk, slot.code) },
          duration: 5000,
        });
      },
    });
    next = h(
      'div',
      { class: 'next-cell', dataset: { next: slot.code } },
      input,
      h('span', { class: 'next-cell__meta' },
        h('span', null, t('program.nextWeek', { n: wk })),
        ov
          ? h('button', {
              type: 'button',
              class: 'link-btn',
              'data-action': 'undo-override',
              'aria-label': t('program.undoLabel', { name }),
              onclick: () => {
                actions.removeOverride(wk, slot.code);
                toast(t('program.overrideRemoved', { name }));
              },
            }, h('span', { html: iconSvg('undo', 14), 'aria-hidden': 'true' }), t('app.undo'))
          : null),
    );
  }
  return {
    group: groupBadge(slot.group),
    exercise: picker,
    testW,
    testR,
    oneRM: h('span', { class: 'num-text' }, oneRM === null ? '-' : fmtKg(engine.mround(oneRM, 0.5))),
    start: h('div', { class: 'start-cell' }, start, slot.startWeightManual ? h('span', { class: 'chip chip--manual', title: t('setup.manual') }, t('setup.manual')) : null),
    next,
    inc: h('span', { class: 'num-text' }, slot.incrementKg ? `+${fmtNum(slot.incrementKg)} kg` : '-'),
    scheme: schemeChip(slot.scheme),
    rpe: rpeBadge(slot.rpe) || h('span', { class: 'muted' }, '-'),
  };
}

const COLUMNS = () => [
  { key: 'group', label: t('program.colGroup'), className: 'col-group' },
  { key: 'exercise', label: t('program.colExercise'), className: 'col-ex' },
  { key: 'testW', label: t('program.colTestWeight'), className: 'col-in' },
  { key: 'testR', label: t('program.colTestReps'), className: 'col-in-s' },
  { key: 'oneRM', label: t('program.col1RM'), num: true },
  { key: 'start', label: t('program.colStart'), className: 'col-in' },
  { key: 'next', label: t('program.colNext'), className: 'col-next' },
  { key: 'inc', label: t('program.colInc'), num: true },
  { key: 'scheme', label: t('program.colScheme') },
  { key: 'rpe', label: t('program.colRpe') },
];

function slotCardPhone(slot, ctx) {
  const c = cells(slot, ctx);
  return h(
    'article',
    { class: 'card pslot', dataset: { group: slot.group, slot: slot.code } },
    h('div', { class: 'pslot__head' }, c.group, h('span', { class: 'pslot__code' }, slot.code), c.scheme, rpeBadge(slot.rpe), slot.incrementKg ? h('span', { class: 'chip' }, c.inc) : null),
    c.exercise,
    slot.bodyweight
      ? h('p', { class: 'muted' }, t('program.bodyweight'))
      : h(
          'div',
          { class: 'pslot__grid' },
          h('div', { class: 'pfield' }, h('span', { class: 'field__label' }, t('program.colTestWeight')), c.testW),
          h('div', { class: 'pfield' }, h('span', { class: 'field__label' }, t('program.colTestReps')), c.testR),
          h('div', { class: 'pfield' }, h('span', { class: 'field__label' }, t('program.col1RM')), c.oneRM),
          h('div', { class: 'pfield' }, h('span', { class: 'field__label' }, t('program.colStart')), c.start),
          h('div', { class: 'pfield pfield--wide' }, h('span', { class: 'field__label' }, t('program.colNext')), c.next),
        ),
  );
}

function restEditor() {
  const program = store.get().program;
  const rs = { G1: 120, G2: 90, G3: 60, G4: 60, warmup: 30, ...(program.config.restSeconds || {}) };
  const keys = ['G1', 'G2', 'G3', 'G4', 'warmup'];
  return h(
    'div',
    { class: 'rest-grid' },
    keys.map((k) =>
      numberField({
        label: k === 'warmup' ? t('program.restWarmup') : `${k} · ${t(`group.${k}`)}`,
        value: rs[k],
        decimal: false,
        suffix: t('app.sn'),
        fk: `rest-${k}`,
        onCommit: (v) => {
          if (v === null || v < 0) return;
          actions.saveRestSeconds({ ...rs, [k]: Math.round(v) });
          toast(t('program.restSaved'), { kind: 'success', id: 'rest-saved' });
        },
      }),
    ),
  );
}

export function render(ctx) {
  const s = store.get();
  const program = s.program;
  const pos = store.position();
  const wide = isWide();
  const blocks = WORKOUTS.map((code) => {
    const slots = program.config.slots.filter((sl) => sl.workout === code);
    if (!slots.length) return null;
    const body = wide
      ? table({
          className: 'tbl--program',
          caption: t('home.workoutTitle', { code }),
          columns: COLUMNS(),
          rows: slots.map((sl) => ({ cells: cells(sl, ctx), dataset: { slot: sl.code, group: sl.group } })),
        })
      : h('div', { class: 'pslots' }, slots.map((sl) => slotCardPhone(sl, ctx)));
    return section({ title: t('home.workoutTitle', { code }), className: 'program__block', id: `prog-${code}` }, body);
  });

  const weeks = program.config.weeks || 12;
  const weekLinks = segmented({
    label: t('program.weeks'),
    scroll: true,
    value: String(pos?.weekNo ?? 1),
    options: [
      ...Array.from({ length: weeks }, (_, i) => ({ value: String(i + 1), label: String(i + 1), href: href(`/week/${i + 1}`), ariaLabel: t('week.weekChip', { n: i + 1 }) })),
      { value: String(weeks + 1), label: t('week.restShort'), href: href(`/week/${weeks + 1}`), ariaLabel: t('week.restTitle') },
    ],
  });

  return h(
    'div',
    { class: 'program' },
    h('p', { class: 'lead' }, pos?.isRestWeek ? t('program.cycleRest', { n: program.cycle_no || 1 }) : t('program.cycle', { n: program.cycle_no || 1, w: pos?.weekNo ?? 1 }), ' · ', t('program.intro')),
    section({ title: t('program.weeks'), className: 'program__weeks' }, weekLinks),
    blocks,
    section({ title: t('program.restTitle'), sub: t('program.restIntro'), id: 'rest-seconds' }, restEditor()),
    section(
      { title: t('program.danger'), className: 'danger-zone' },
      h('div', { class: 'card danger' },
        h('p', null, t('program.restartBody')),
        h('button', {
          type: 'button',
          class: 'btn btn--danger',
          'data-action': 'restart-cycle',
          onclick: async () => {
            const ok = await confirmDialog({ title: t('program.restartTitle'), body: t('program.restartBody'), confirmText: t('program.restartConfirm'), danger: true });
            if (!ok) return;
            const next = await actions.startNewCycle({}).catch(() => null);
            if (next) {
              toast(t('home.newCycleDone', { n: next.cycle_no }), { kind: 'success' });
              ctx.navigate('/home');
            }
          },
        }, t('program.restart'))),
    ),
  );
}

export function mounted(el) {
  let target = null;
  try {
    target = sessionStorage.getItem('vf.program.scroll');
    sessionStorage.removeItem('vf.program.scroll');
  } catch {
    /* private mode */
  }
  if (target) {
    const sec = el.querySelector(`#${CSS.escape(target)}`);
    sec?.scrollIntoView({ block: 'start' });
    sec?.querySelector('input')?.focus({ preventScroll: true });
  }
}
