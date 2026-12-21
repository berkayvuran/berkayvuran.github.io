// Small building blocks shared by several screens.

import { h } from '../components/dom.js';
import { t, fmtScheme, rpeText } from '../i18n.js';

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
        if (v === '__other') onCustom(true);
        else onChange(v);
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
        value: value && !options.includes(value) ? value : '',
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
  return h('div', { class: 'picker' }, h('span', { class: 'select' }, select), text ? h('span', { class: 'input' }, text) : null);
}

/** Empty state block. */
export function empty(text) {
  return h('p', { class: 'empty' }, text);
}
