// #/program: the Başlangıç sheet, always editable. Table on desktop, cards on the phone.
// "Sonraki antrenman" edits the planned weight of the slot's next open workout: the current week when the
// slot's workout is still open this week, else the next week. It is stored as a weight override for that
// week and can be undone (the override row is removed).

import { h } from '../components/dom.js';
import { iconSvg } from '../components/icons.js';
import { numberField } from '../components/stepper.js';
import { confirmDialog } from '../components/sheet.js';
import { toast } from '../components/toast.js';
import { table, watchOverflow } from '../components/table.js';
import * as store from '../store.js';
import * as engine from '../engine.js';
import * as actions from '../actions.js';
import { href } from '../router.js';
import { t, fmtKg, fmtNum } from '../i18n.js';
import { exercisePicker, groupBadge, schemeChip, rpeBadge, section, bodyweightToken } from './common.js';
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

/**
 * Cells of one slot. In the table (inTable) the unit lives in the column header, so the inputs carry no "kg", and
 * the badge sits in the exercise cell. sectionWeek: the week the section title already names; a row whose next
 * week is the same shows no week of its own.
 */
function cells(slot, ctx, { inTable = false, sectionWeek = null } = {}) {
  const fk = `prog-${slot.code}`;
  const name = slot.exercise;
  const kg = inTable ? null : 'kg';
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
  const exercise = inTable ? h('div', { class: 'prog-ex' }, groupBadge(slot.group), picker) : picker;
  if (slot.bodyweight) {
    return { group: groupBadge(slot.group), exercise, testW: bodyweightToken(), testR: '', oneRM: '', start: '', next: '', inc: '', scheme: schemeChip(slot.scheme), rpe: rpeBadge(slot.rpe) || '' };
  }
  const oneRM = engine.epley1RM(slot.test?.weightKg, slot.test?.reps);
  const testW = numberField({
    ariaLabel: t('program.testWeightLabel', { name }),
    value: slot.test?.weightKg ?? null,
    suffix: kg,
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
    suffix: kg,
    fk: `${fk}:sw`,
    className: 'input--cell',
    onCommit: (v) => actions.updateSlot(slot.code, { startWeightKg: v, startWeightManual: v !== null }),
  });

  const wk = nextWeekFor(slot);
  let next = '';
  if (wk !== null) {
    const ov = overrideFor(wk, slot.code);
    const planned = store.plannedWeight(slot.code, wk);
    // The week is said once in the section title; a row only repeats it when it differs (or to offer Geri al).
    const ownWeek = !inTable || wk !== sectionWeek || !!ov;
    const input = numberField({
      ariaLabel: t('program.nextLabel', { name }),
      value: planned,
      suffix: kg,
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
      ownWeek && h('span', { class: 'next-cell__meta' },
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
  // Empty cells stay blank: a "-" in a table of numbers reads like a value.
  return {
    group: groupBadge(slot.group),
    exercise,
    testW,
    testR,
    oneRM: oneRM === null ? '' : h('span', { class: 'num-text' }, inTable ? fmtNum(engine.mround(oneRM, 0.5)) : fmtKg(engine.mround(oneRM, 0.5))),
    // A start weight typed by hand says so under the field, the way "Sonraki" names its week.
    start: h('div', { class: 'start-cell' }, start, slot.startWeightManual ? h('span', { class: 'start-cell__meta', title: t('program.manualHint') }, t('setup.manual')) : null),
    next,
    inc: slot.incrementKg ? h('span', { class: 'num-text' }, `+${fmtNum(slot.incrementKg)} kg`) : '',
    scheme: schemeChip(slot.scheme),
    rpe: rpeBadge(slot.rpe) || '',
  };
}

const COLUMNS = () => [
  { key: 'exercise', label: t('program.colExercise'), className: 'col-ex' },
  { key: 'testW', label: t('program.withKg', { label: t('program.colTestWeight') }), className: 'col-in' },
  { key: 'testR', label: t('program.colTestReps'), className: 'col-in-s' },
  // Every column reads from the left, like the inputs: no ragged mix of left and right edges.
  { key: 'oneRM', label: t('program.withKg', { label: t('program.col1RM') }) },
  { key: 'start', label: t('program.withKg', { label: t('program.colStart') }), className: 'col-in' },
  { key: 'next', label: t('program.withKg', { label: t('program.colNextShort') }), className: 'col-next' },
  { key: 'inc', label: t('program.colInc') },
  { key: 'scheme', label: t('program.colScheme') },
  { key: 'rpe', label: t('program.colRpe') },
];

/** The week most rows of a workout point "Sonraki" at: named once in the section title. */
function sectionWeekFor(slots) {
  const counts = new Map();
  for (const sl of slots) {
    if (sl.bodyweight) continue;
    const wk = nextWeekFor(sl);
    if (wk !== null) counts.set(wk, (counts.get(wk) || 0) + 1);
  }
  let best = null;
  for (const [wk, n] of counts) if (best === null || n > counts.get(best)) best = wk;
  return best;
}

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
  const rs = { ...store.DEFAULT_REST, ...(program.config.restSeconds || {}) };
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
    const sectionWeek = wide ? sectionWeekFor(slots) : null;
    const body = wide
      ? table({
          className: 'tbl--program',
          caption: t('home.workoutTitle', { code }),
          columns: COLUMNS(),
          rows: slots.map((sl) => ({ cells: cells(sl, ctx, { inTable: true, sectionWeek }), dataset: { slot: sl.code, group: sl.group } })),
        })
      : h('div', { class: 'pslots' }, slots.map((sl) => slotCardPhone(sl, ctx)));
    const title = sectionWeek === null ? t('home.workoutTitle', { code }) : t('program.blockTitle', { code, n: sectionWeek });
    return section({ title, className: 'program__block', id: `prog-${code}` }, body);
  });

  // The week tables are one tap away from the lead line (a switcher here looked like a filter of this page).
  const weekNo = pos?.weekNo ?? 1;
  const weekLink = h('a', { class: 'link-btn program__week-link', href: href(`/week/${weekNo}`), 'data-action': 'week-table' },
    pos?.isRestWeek ? t('program.openRestWeek') : t('program.openWeek', { n: weekNo }));

  return h(
    'div',
    { class: 'program' },
    h('div', { class: 'program__lead' },
      h('p', { class: 'lead' }, pos?.isRestWeek ? t('program.cycleRest', { n: program.cycle_no || 1 }) : t('program.cycle', { n: program.cycle_no || 1, w: weekNo }), ' · ', t('program.intro')),
      weekLink),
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
            const next = await actions.startNewCycle().catch(() => null);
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
  watchOverflow();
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
