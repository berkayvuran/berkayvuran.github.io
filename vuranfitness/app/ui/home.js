// #/home (Bugün): week position, A/B/C progress, this week's body weight, the suggested workout card,
// rest-week cards and the cycle-complete card.

import { h } from '../components/dom.js';
import { iconSvg } from '../components/icons.js';
import { numberField } from '../components/stepper.js';
import { openSheet, confirmDialog } from '../components/sheet.js';
import { toast } from '../components/toast.js';
import * as store from '../store.js';
import * as actions from '../actions.js';
import { href } from '../router.js';
import { t, fmtKg, todayISO } from '../i18n.js';
import { groupBadge, schemeChip } from './common.js';
import { workoutName } from './shell.js';

const ui = { editingBw: false };

export function title() {
  return t('home.title');
}

function weekTitle(pos) {
  return pos.isRestWeek ? t('home.restWeek') : t('home.week', { n: pos.weekNo, total: pos.weeks });
}

function pills(pos) {
  const codes = store.workoutCodes(pos.weekNo);
  return h(
    'ol',
    { class: 'pills', 'aria-label': t('home.progress') },
    codes.map((code) => {
      const state = store.workoutState(pos.weekNo, code);
      const label = { done: t('home.stateDone'), skipped: t('home.stateSkipped'), active: t('home.stateActive'), open: t('home.stateOpen') }[state];
      const mark = state === 'done' ? iconSvg('check', 16) : state === 'skipped' ? iconSvg('skip', 16) : '';
      return h(
        'li',
        { class: ['pill', `pill--${state}`], dataset: { code, state } },
        h('a', { class: 'pill__link', href: href(`/workout/${code}`), 'aria-label': t('home.pillLabel', { code: workoutName(code), state: label }) },
          h('span', { class: 'pill__code', 'aria-hidden': 'true' }, code.replace('R', 'D')),
          mark ? h('span', { class: 'pill__mark', html: mark, 'aria-hidden': 'true' }) : null,
          h('span', { class: 'pill__state', 'aria-hidden': 'true' }, label),
        ),
      );
    }),
  );
}

function bodyWeightRow(pos, ctx) {
  const row = store.get().bodyWeights.find((b) => b.week_no === pos.weekNo);
  const value = row ? Number(row.weight_kg) : null;
  if (ui.editingBw) {
    let pending = value;
    const save = () => {
      ui.editingBw = false;
      if (pending !== null && pending > 0) {
        actions.saveBodyWeight(pos.weekNo, pending, todayISO());
        toast(t('home.bodyWeightSaved'), { kind: 'success' });
      }
      ctx.rerender();
    };
    const field = numberField({
      ariaLabel: t('home.bodyWeightInput'),
      value,
      suffix: 'kg',
      fk: 'home-bw',
      onInput: (v) => {
        pending = v;
      },
      onCommit: (v) => {
        pending = v;
      },
    });
    field.input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') save();
      if (e.key === 'Escape') {
        ui.editingBw = false;
        ctx.rerender();
      }
    });
    return h(
      'div',
      { class: 'card bw-row bw-row--edit' },
      h('span', { class: 'bw-row__icon', html: iconSvg('scale', 22), 'aria-hidden': 'true' }),
      h('span', { class: 'bw-row__label' }, t('home.bodyWeight')),
      field,
      h('button', { type: 'button', class: 'btn btn--primary btn--sm', 'data-action': 'bw-save', onclick: save }, t('app.save')),
    );
  }
  return h(
    'div',
    { class: 'card bw-row' },
    h('span', { class: 'bw-row__icon', html: iconSvg('scale', 22), 'aria-hidden': 'true' }),
    h(
      'div',
      { class: 'bw-row__text' },
      h('span', { class: 'bw-row__label' }, t('home.bodyWeight')),
      h('span', { class: ['bw-row__value', value === null && 'is-empty'], 'data-bw': '' }, value === null ? t('home.bodyWeightEmpty') : t('home.bodyWeightValue', { v: fmtKg(value) })),
    ),
    h(
      'button',
      {
        type: 'button',
        class: 'btn btn--secondary btn--sm',
        'data-action': 'bw-edit',
        onclick: () => {
          ui.editingBw = true;
          ctx.rerender();
        },
      },
      value === null ? t('home.bodyWeightAdd') : t('app.edit'),
    ),
  );
}

function exerciseList(weekNo, code) {
  const slots = store.slotsForWorkout(code);
  return h(
    'ul',
    { class: 'ex-list' },
    slots.map((sl) => {
      const planned = sl.bodyweight ? null : store.plannedWeight(sl.code, weekNo);
      const logged = store.setsFor(weekNo, code, sl.code).length;
      const total = store.setCount(sl);
      return h(
        'li',
        { class: ['ex-list__item', logged >= total && 'is-done'], dataset: { group: sl.group, slot: sl.code } },
        h('span', { class: 'ex-list__bar', 'aria-hidden': 'true' }),
        h('span', { class: 'ex-list__name' }, sl.exercise),
        h(
          'span',
          { class: 'ex-list__meta' },
          schemeChip(sl.scheme),
          h(
            'span',
            { class: ['ex-list__kg', planned === null && !sl.bodyweight && 'is-missing'], 'data-planned': sl.code },
            sl.bodyweight ? t('setup.bodyweight') : planned === null ? t('home.weightMissing') : fmtKg(planned),
          ),
        ),
      );
    }),
  );
}

function workoutCard(weekNo, code, { primary, ctx }) {
  const state = store.workoutState(weekNo, code);
  const active = state === 'active';
  const prog = store.workoutProgress(weekNo, code);
  return h(
    'article',
    { class: ['card', 'wcard', primary && 'wcard--primary'], dataset: { workout: code } },
    h(
      'header',
      { class: 'wcard__head' },
      h('div', null,
        h('p', { class: 'eyebrow' }, active ? t('home.inProgress') : t('home.suggested')),
        h('h2', { class: 'wcard__title' }, workoutName(code)),
      ),
      h('span', { class: 'wcard__count' }, active ? t('workout.done', { n: prog.loggedSets, total: prog.totalSets }) : t('home.exercises', { n: prog.totalSlots })),
    ),
    exerciseList(weekNo, code),
    primary
      ? h(
          'div',
          { class: 'wcard__actions' },
          h('a', { class: 'btn btn--primary btn--lg btn--block', href: href(`/workout/${code}`), 'data-action': 'start' },
            h('span', { class: 'btn__icon', html: iconSvg('play', 18) }), active ? t('home.continue') : t('home.start')),
          h('div', { class: 'wcard__secondary' },
            h('button', { type: 'button', class: 'btn btn--secondary', 'data-action': 'pick', onclick: () => openPicker(ctx) }, t('home.pick')),
            h('button', { type: 'button', class: 'btn btn--ghost', 'data-action': 'skip', onclick: () => askSkip(weekNo, code) }, t('home.skip')),
          ),
        )
      : h(
          'div',
          { class: 'wcard__actions' },
          h('a', { class: 'btn btn--secondary btn--block', href: href(`/workout/${code}`), 'data-action': 'start' },
            h('span', { class: 'btn__icon', html: iconSvg('play', 18) }), active ? t('home.continue') : t('home.start')),
        ),
  );
}

async function askSkip(weekNo, code) {
  const ok = await confirmDialog({
    title: t('home.skipTitle', { name: workoutName(code) }),
    // Sets already logged stay and the missing ones count as 0 reps: that is a fail for last-set slots.
    body: store.workoutProgress(weekNo, code).loggedSets > 0 ? t('home.skipBodyLogged') : t('home.skipBody'),
    confirmText: t('home.skipConfirm'),
  });
  if (!ok) return;
  actions.skipWorkout(weekNo, code);
  toast(t('home.skipped', { name: workoutName(code) }));
}

function openPicker(ctx) {
  const pos = store.position();
  if (!pos) return;
  const sheet = openSheet({
    title: t('home.pickTitle'),
    body: [
      h('p', { class: 'sheet__text' }, t('home.pickHint')),
      h(
        'ul',
        { class: 'pick-list' },
        pos.pending.map((code) => {
          const prog = store.workoutProgress(pos.weekNo, code);
          const names = store.slotsForWorkout(code).map((s) => s.exercise).join(' · ');
          return h(
            'li',
            { class: 'pick-list__item', dataset: { workout: code } },
            h('div', { class: 'pick-list__text' },
              h('span', { class: 'pick-list__title' }, workoutName(code)),
              h('span', { class: 'pick-list__sub' }, names || t('home.exercises', { n: prog.totalSlots })),
            ),
            h('div', { class: 'pick-list__actions' },
              h('button', {
                type: 'button',
                class: 'btn btn--ghost btn--sm',
                'aria-label': t('home.pickSkipLabel', { code }),
                'data-action': 'pick-skip',
                onclick: async () => {
                  sheet.close();
                  await askSkip(pos.weekNo, code);
                },
              }, t('home.pickSkip')),
              h('button', {
                type: 'button',
                class: 'btn btn--primary btn--sm',
                'aria-label': t('home.pickStartLabel', { code }),
                'data-action': 'pick-start',
                onclick: () => {
                  sheet.close();
                  ctx.navigate(`/workout/${code}`);
                },
              }, t('home.pickStart')),
            ),
          );
        }),
      ),
    ],
  });
}

function cycleDoneCard(ctx) {
  const program = store.get().program;
  return h(
    'article',
    { class: 'card celebrate' },
    h('span', { class: 'celebrate__icon', html: iconSvg('trophy', 36), 'aria-hidden': 'true' }),
    h('h2', { class: 'celebrate__title' }, t('home.cycleDoneTitle')),
    h('p', { class: 'celebrate__body' }, t('home.cycleDoneBody')),
    h(
      'button',
      {
        type: 'button',
        class: 'btn btn--primary btn--lg',
        'data-action': 'new-cycle',
        onclick: async () => {
          const ok = await confirmDialog({ title: t('home.newCycleTitle'), body: t('home.newCycleBody'), confirmText: t('home.newCycleConfirm') });
          if (!ok) return;
          const next = await actions.startNewCycle(actions.lastWeights()).catch(() => null);
          if (next) {
            toast(t('home.newCycleDone', { n: next.cycle_no }), { kind: 'success' });
            ctx.navigate('/home');
          }
        },
      },
      t('home.newCycle'),
    ),
    h('p', { class: 'muted' }, t('home.cycle', { n: program.cycle_no || 1 })),
  );
}

export function render(ctx) {
  const s = store.get();
  const pos = store.position();
  if (!pos) return h('div');
  const hero = h(
    'div',
    { class: 'home__hero' },
    h('div', null,
      h('p', { class: 'eyebrow' }, t('home.cycle', { n: s.program.cycle_no || 1 })),
      h('p', { class: 'home__week', 'data-week': pos.weekNo }, weekTitle(pos)),
      pos.isRestWeek ? h('p', { class: 'muted' }, t('home.restWeekSub')) : null,
    ),
    pills(pos),
  );

  let main;
  if (pos.cycleComplete) {
    main = cycleDoneCard(ctx);
  } else if (pos.isRestWeek) {
    main = h('div', { class: 'home__cards' }, pos.pending.map((code, i) => workoutCard(pos.weekNo, code, { primary: i === 0, ctx })));
  } else {
    const sug = store.suggestedWorkout();
    main = sug ? workoutCard(sug.weekNo, sug.code, { primary: true, ctx }) : null;
  }

  return h(
    'div',
    { class: 'home' },
    h(
      'div',
      { class: 'home__side' },
      hero,
      bodyWeightRow(pos, ctx),
      h('a', { class: 'card week-link', href: href(`/week/${pos.weekNo}`), 'data-action': 'week-table' },
        h('span', { class: 'week-link__icon', html: iconSvg('calendar', 22), 'aria-hidden': 'true' }),
        h('span', { class: 'week-link__text' }, pos.isRestWeek ? t('home.restWeekTable') : t('home.weekTable', { n: pos.weekNo })),
        h('span', { class: 'week-link__chev', html: iconSvg('chevronRight', 20), 'aria-hidden': 'true' })),
    ),
    h('div', { class: 'home__main' }, main),
  );
}

export function mounted(el) {
  if (ui.editingBw) el.querySelector('[data-fk="home-bw"]')?.focus();
}
