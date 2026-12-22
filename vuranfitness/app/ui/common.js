// Small building blocks shared by several screens.

import { h } from '../components/dom.js';
import { t, fmtScheme, rpeText, fmtKg } from '../i18n.js';

/** Section with a heading, optional sub line and optional trailing actions. */
export function section({ title, sub, actions, className, id, level = 2 }, ...children) {
  const tag = `h${level}`;
  return h(
    'section',
    { class: ['section', className], id: id || null, 'aria-labelledby': id ? `${id}-title` : null },
    title || actions
      ? h(
          'div',
          { class: 'section__head' },
          h('div', { class: 'section__titles' }, title ? h(tag, { class: 'section__title', id: id ? `${id}-title` : null }, title) : null, sub ? h('p', { class: 'section__sub' }, sub) : null),
          actions ? h('div', { class: 'section__actions' }, actions) : null,
        )
      : null,
    children,
  );
}

/** Group badge "G1" coloured by group. */
export function groupBadge(group) {
  return h('span', { class: 'gbadge', dataset: { group }, title: t(`group.${group}`) }, group);
}

/** Scheme chip "4×5+". */
export function schemeChip(scheme) {
  return h('span', { class: 'chip chip--scheme' }, fmtScheme(scheme));
}

/** RPE badge, with its description when `long`. null when the slot has no RPE. */
export function rpeBadge(rpe, long = false) {
  if (rpe === null || rpe === undefined || rpe === '') return null;
  return h(
    'span',
    { class: 'chip chip--rpe', title: rpeText(rpe) },
    t('workout.rpe', { v: rpe }),
    long ? h('span', { class: 'chip__desc' }, ` · ${rpeText(rpe)}`) : null,
  );
}

// The picker that just switched to "Başka…": its (re-rendered) name field gets focus with the name selected.
let selectNext = null;

/** Exercise select: the slot's options + "Başka…" with a free-text input. */
export function exercisePicker({ slot, value, custom, onChange, onCustom, fk, label }) {
  const options = Array.isArray(slot.options) ? slot.options : [];
  const isCustom = custom || (value && !options.includes(value));
  const select = h(
    'select',
    {
      class: 'select__control',
      'aria-label': label || t('setup.exercise'),
      dataset: { fk: fk ? `${fk}:sel` : null },
      onchange: (e) => {
        const v = e.target.value;
        if (v === '__other') {
          selectNext = fk || '';
          onCustom(true);
        } else onChange(v);
      },
    },
    options.map((o) => h('option', { value: o, selected: !isCustom && o === value }, o)),
    h('option', { value: '__other', selected: !!isCustom }, t('setup.other')),
  );
  const text = isCustom
    ? h('input', {
        class: 'input__control',
        type: 'text',
        autocomplete: 'off',
        'aria-label': t('setup.customName'),
        placeholder: t('setup.customName'),
        // Switching to "Başka…" keeps the current name in the field (selected), so it never goes blank.
        value: value || '',
        dataset: { fk: fk ? `${fk}:txt` : null },
        onchange: (e) => {
          const v = e.target.value.trim();
          if (v) onChange(v, true);
        },
        onkeydown: (e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            e.target.blur();
          }
        },
      })
    : null;
  if (text && selectNext !== null && selectNext === (fk || '')) {
    selectNext = null;
    requestAnimationFrame(() => {
      if (!text.isConnected) return;
      text.focus();
      text.select();
    });
  }
  return h('div', { class: 'picker' }, h('span', { class: 'select' }, select), text ? h('span', { class: 'input' }, text) : null);
}

/**
 * Bodyweight in a kg column: a short muted "VA" (full words for hover and assistive tech) instead of a long phrase
 * that widens the column.
 */
export function bodyweightToken() {
  const full = t('setup.bodyweight');
  return h('span', { class: 'bw-token', title: full }, h('span', { 'aria-hidden': 'true' }, t('setup.bodyweightShort')), h('span', { class: 'sr-only' }, full));
}

/** Lifted with a dumbbell in each hand (the program's plain "Lateral Raises" is the dumbbell version too). */
export function isDumbbell(name) {
  return /dumbbell|\bdb\b|^lateral raises?$/i.test(String(name || '').trim());
}

/** "İki dumbbell'ın toplamı · her el 12,5 kg"; only the first part while there is no weight. */
export function perHandText(totalKg) {
  return totalKg === null || totalKg === undefined ? t('workout.dumbbellHint') : t('workout.dumbbellHands', { kg: fmtKg(totalKg / 2) });
}

/** Empty state block. */
export function empty(text) {
  return h('p', { class: 'empty' }, text);
}
