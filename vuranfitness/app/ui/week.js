// #/week/:n: the Hafta N sheet. Three blocks A/B/C (two rest blocks for the rest week), one row per exercise:
// Kg, scheme, RPE, warm-ups, Set 1..4, note. Desktop: cells are editable in place (Enter → next cell, Esc →
// cancel). Phone: read-only, same layout, horizontally scrollable.
//
// Saving a set cell changes only the reps of a logged set (its weight and logged_at stay); a new set takes the
// row's Kg. Saving the Kg cell rewrites the weight of every logged set of that row, or, with nothing logged
// yet, stores a weight override for that week.

import { h, renderState } from '../components/dom.js';
import { segmented } from '../components/segmented.js';
import { toast } from '../components/toast.js';
import * as store from '../store.js';
import * as engine from '../engine.js';
import * as actions from '../actions.js';
import { href } from '../router.js';
import { t, fmtNum, fmtKg, fmtDate, fmtScheme, parseNum } from '../i18n.js';
import { workoutName } from './shell.js';
import { clearDraftWeight } from './workout.js';
import { groupBadge } from './common.js';

const isWide = () => window.matchMedia('(min-width: 900px)').matches;

function weekNo(ctx) {
  const weeks = store.get().program?.config?.weeks || 12;
  const n = Number(ctx.route.params.n) || 1;
  return Math.min(Math.max(1, n), weeks + 1);
}

export function title(ctx) {
  const weeks = store.get().program?.config?.weeks || 12;
  const n = weekNo(ctx);
  return n > weeks ? t('week.restTitle') : t('week.title', { n });
}

function rowWeight(n, code, sl) {
  if (sl.bodyweight) return { kg: null, logged: false };
  const logged = engine.workingWeight(store.history(), store.get().program.id, n, sl.code);
  if (logged !== null) return { kg: logged, logged: true };
  return { kg: store.plannedWeight(sl.code, n), logged: false };
}

function statusText(n, code) {
  const w = store.workout(n, code);
  const state = store.workoutState(n, code);
  if (state === 'done') return t('week.statusDone', { date: fmtDate(w.finished_at) });
  if (state === 'skipped') return t('week.statusSkipped', { date: fmtDate(w.finished_at) });
  if (state === 'active') return t('week.statusStarted', { date: fmtDate(w?.started_at || store.setsFor(n, code, store.slotsForWorkout(code)[0]?.code)[0]?.logged_at) });
  return t('week.statusOpen');
}

/** Editable cell input (desktop). */
function cellInput({ value, label, fk, onCommit, decimal = true, text = false, className }) {
  const shown = value === null || value === undefined ? '' : text ? String(value) : fmtNum(value);
  const input = h('input', {
    class: ['cell-input', className],
    type: 'text',
    inputmode: text ? 'text' : decimal ? 'decimal' : 'numeric',
    autocomplete: 'off',
    'aria-label': label,
    value: shown,
    dataset: { fk, cell: '' },
  });
  let original = shown;
  const commit = () => {
    // A re-render replaces the input; a detached one must not save (its value lives on in the new input).
    if (!input.isConnected || renderState.replacing) return;
    const raw = input.value.trim();
    if (raw === original) return;
    if (text) {
      original = raw;
      onCommit(raw, input);
      return;
    }
    const v = raw === '' ? null : parseNum(raw);
    if (raw !== '' && v === null) {
      input.setAttribute('aria-invalid', 'true');
      return;
    }
    input.removeAttribute('aria-invalid');
    const ok = onCommit(v, input);
    if (ok === false) input.value = original;
    else original = raw;
  };
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      commit();
      const all = [...document.querySelectorAll('[data-cell]:not([disabled])')];
      const i = all.indexOf(input);
      const next = all[i + (e.shiftKey ? -1 : 1)];
      if (next) {
        next.focus();
        next.select?.();
      } else input.blur();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      input.value = original;
      input.removeAttribute('aria-invalid');
      input.blur();
    }
  });
  input.addEventListener('change', commit);
  input.addEventListener('focus', () => input.select());
  return input;
}

function block(n, code, maxSets, editable) {
  const slots = store.slotsForWorkout(code);
  const head = h(
    'tr',
    null,
    h('th', { scope: 'col', class: 'col-ex' }, t('week.colExercise')),
    h('th', { scope: 'col', class: 'num col-kg' }, t('week.colKg')),
    h('th', { scope: 'col' }, t('week.colScheme')),
    h('th', { scope: 'col' }, t('week.colRpe')),
    h('th', { scope: 'col', class: 'col-warm' }, t('week.colWarmups')),
    Array.from({ length: maxSets }, (_, i) => h('th', { scope: 'col', class: 'num col-set' }, t('week.colSet', { n: i + 1 }))),
    h('th', { scope: 'col', class: 'col-note' }, t('week.colNote')),
  );
  const rows = slots.map((sl) => {
    const sets = store.setsFor(n, code, sl.code);
    const count = store.setCount(sl);
    const { kg, logged } = rowWeight(n, code, sl);
    const warm = sl.bodyweight ? [] : engine.warmups(kg, sl.warmups);
    const note = actions.noteOf(n, code, sl.code);
    const fk = `wk-${n}-${sl.code}`;
    let kgCell;
    if (sl.bodyweight) kgCell = h('span', { class: 'muted' }, t('setup.bodyweight'));
    else if (editable) {
      kgCell = cellInput({
        value: kg,
        label: t('week.kgLabel', { name: sl.exercise }),
        fk: `${fk}-kg`,
        className: logged ? null : 'is-planned',
        onCommit: (v) => {
          const now = store.setsFor(n, code, sl.code); // fresh: the row may have been rendered before a set was saved
          if (now.length) {
            if (v === null) return false;
            actions.saveSets(now.map((r) => ({ week_no: n, workout_code: code, slot_code: sl.code, set_no: r.set_no, weight_kg: v, reps: r.reps, note: r.note ?? null, logged_at: r.logged_at })));
          } else if (v === null) {
            if (store.get().overrides.some((o) => o.week_no === n && o.slot_code === sl.code)) actions.removeOverride(n, sl.code);
          } else {
            actions.setOverride(n, sl.code, v);
            clearDraftWeight(n, sl.code);
          }
          return true;
        },
      });
    } else kgCell = h('span', { class: ['num-text', !logged && 'is-planned'], title: logged ? null : t('week.plannedHint') }, kg === null ? '-' : fmtNum(kg));

    const setCells = Array.from({ length: maxSets }, (_, i) => {
      const setNo = i + 1;
      const row = sets.find((x) => x.set_no === setNo);
      if (setNo > count) return h('td', { class: 'num col-set is-na', 'aria-hidden': 'true' }, '');
      if (!editable) return h('td', { class: ['num', 'col-set', row && 'is-logged'] }, row ? String(row.reps) : '');
      return h(
        'td',
        { class: ['num', 'col-set', row && 'is-logged'] },
        cellInput({
          value: row ? row.reps : null,
          decimal: false,
          label: t('week.cellLabel', { name: sl.exercise, n: setNo }),
          fk: `${fk}-s${setNo}`,
          onCommit: (v) => {
            if (v === null) {
              if (row) actions.removeSet({ week_no: n, workout_code: code, slot_code: sl.code, set_no: setNo });
              return true;
            }
            const key = { week_no: n, workout_code: code, slot_code: sl.code, set_no: setNo };
            const reps = Math.max(0, Math.round(v));
            // Fresh: the row may have been rendered before this set was saved or corrected elsewhere.
            const existing = store.setsFor(n, code, sl.code).find((x) => x.set_no === setNo);
            if (existing) {
              actions.saveSets([{ ...key, weight_kg: existing.weight_kg ?? null, reps, logged_at: existing.logged_at }]);
              return true;
            }
            const weight = sl.bodyweight ? null : rowWeight(n, code, sl).kg;
            if (!sl.bodyweight && weight === null) {
              toast(t('week.needKg'), { kind: 'error' });
              return false;
            }
            actions.saveSets([{ ...key, weight_kg: weight, reps }]);
            return true;
          },
        }),
      );
    });

    const noteCell = editable
      ? cellInput({
          value: note,
          text: true,
          label: t('week.noteLabel', { name: sl.exercise }),
          fk: `${fk}-note`,
          className: 'cell-input--text',
          onCommit: (v) => {
            if (!actions.saveNote(n, code, sl.code, v)) toast(t('week.needSet'), { kind: 'error' });
          },
        })
      : h('span', { class: 'note-text' }, note);

    return h(
      'tr',
      { dataset: { slot: sl.code, group: sl.group } },
      h('th', { scope: 'row', class: 'col-ex' }, h('span', { class: 'row-ex' }, groupBadge(sl.group), h('span', { class: 'row-ex__name' }, sl.exercise))),
      h('td', { class: 'num col-kg' }, kgCell),
      h('td', null, fmtScheme(sl.scheme)),
      h('td', null, sl.rpe ?? ''),
      h('td', { class: 'col-warm' }, warm.length ? warm.map(fmtNum).join(' · ') : ''),
      setCells,
      h('td', { class: 'col-note' }, noteCell),
    );
  });
  const state = store.workoutState(n, code);
  return h(
    'section',
    { class: 'wblock', dataset: { workout: code, state }, 'aria-labelledby': `wblock-${code}` },
    h('div', { class: 'wblock__head' },
      h('h2', { class: 'wblock__title', id: `wblock-${code}` }, code.startsWith('R') ? t('week.restBlock', { n: code.slice(1) }) : t('week.block', { code })),
      h('span', { class: ['wblock__status', `is-${state}`] }, statusText(n, code)),
      // The workout route has no week: only the current week's blocks link to it.
      store.position()?.weekNo === n && !store.position()?.cycleComplete
        ? h('a', { class: 'link-btn wblock__open', href: href(`/workout/${code}`), 'aria-label': `${workoutName(code)}: ${t('week.openWorkout')}` }, t('week.openWorkout'))
        : null),
    h('div', { class: 'tbl-wrap', tabindex: '0', role: 'region', 'aria-label': t('week.block', { code }) },
      h('table', { class: ['tbl', 'tbl--week', editable && 'is-editable'] }, h('thead', null, head), h('tbody', null, rows))),
  );
}

export function render(ctx) {
  const program = store.get().program;
  const weeks = program.config.weeks || 12;
  const n = weekNo(ctx);
  const editable = isWide();
  const codes = store.workoutCodes(n);
  const maxSets = Math.max(
    1,
    ...codes.flatMap((c) => store.slotsForWorkout(c).map((sl) => store.setCount(sl))),
  );
  const pos = store.position();
  const chipState = (w) => {
    const cs = store.workoutCodes(w).map((c) => store.workoutState(w, c));
    if (cs.every((s) => s === 'done' || s === 'skipped')) return 'done';
    if (cs.some((s) => s !== 'open')) return 'partial';
    return null;
  };
  const switcher = segmented({
    label: t('week.switch'),
    scroll: true,
    className: 'week__switch',
    value: String(n),
    options: [
      ...Array.from({ length: weeks }, (_, i) => ({ value: String(i + 1), label: String(i + 1), href: href(`/week/${i + 1}`), ariaLabel: t('week.weekChip', { n: i + 1 }), state: chipState(i + 1) || (pos?.weekNo === i + 1 ? 'now' : null) })),
      { value: String(weeks + 1), label: t('week.restShort'), href: href(`/week/${weeks + 1}`), ariaLabel: t('week.restTitle'), state: chipState(weeks + 1) },
    ],
  });
  return h(
    'div',
    { class: 'week', dataset: { week: n } },
    switcher,
    h('p', { class: 'hint' }, editable ? t('week.editHint') : t('week.readOnly')),
    codes.map((c) => block(n, c, maxSets, editable)),
  );
}
