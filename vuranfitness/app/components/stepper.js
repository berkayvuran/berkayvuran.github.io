// Stepper: − value +, with press-and-hold acceleration and a tappable value that opens the keyboard.
// One tap = exactly one step: the change happens on pointerdown and the click that follows is ignored
// (a keyboard activation, click with detail 0, still steps once).

import { h, renderState } from './dom.js';
import { iconSvg } from './icons.js';
import { fmtNum, parseNum, t } from '../i18n.js';

/**
 * @param {object} o
 * @param {number|null} o.value
 * @param {number} [o.step=1]
 * @param {number} [o.min=0]
 * @param {number} [o.max=999]
 * @param {boolean} [o.decimal=false] decimal keyboard and comma formatting
 * @param {'xl'|'m'} [o.size='m']
 * @param {string} o.label accessible name of the group ("Çalışma kilosu")
 * @param {string} [o.unit] small unit text after the number
 * @param {string} [o.placeholder] shown when value is null
 * @param {string} [o.fk] focus key for the value input (focus survives re-renders)
 * @param {(v: number|null) => void} [o.onChange] every change (also each hold repeat)
 * @param {(v: number|null) => void} [o.onCommit] after a tap, a hold or a typed value
 * @returns {HTMLElement & { setValue: (v: number|null) => void, getValue: () => number|null }}
 */
export function stepper(o) {
  const step = o.step ?? 1;
  const min = o.min ?? 0;
  const max = o.max ?? 999;
  let value = o.value ?? null;
  let editing = false;

  const display = h('span', { class: 'stepper__num' });
  const unit = o.unit ? h('span', { class: 'stepper__unit' }, o.unit) : null;
  const valueBtn = h(
    'button',
    {
      type: 'button',
      class: 'stepper__value',
      'aria-label': '',
      dataset: { fk: o.fk ? `${o.fk}:btn` : null },
      onclick: () => startEdit(),
    },
    display,
    unit,
  );
  const input = h('input', {
    class: 'stepper__input',
    type: 'text',
    inputmode: o.decimal ? 'decimal' : 'numeric',
    enterkeyhint: 'done',
    autocomplete: 'off',
    'aria-label': o.label,
    dataset: { fk: o.fk || null },
    hidden: true,
  });

  const clamp = (v) => Math.min(max, Math.max(min, v));
  const round = (v) => Math.round(v * 1000) / 1000;

  function paint() {
    const text = value === null ? (o.placeholder ?? '-') : fmtNum(value);
    display.textContent = text;
    display.classList.toggle('is-empty', value === null);
    valueBtn.setAttribute('aria-label', `${o.label}: ${value === null ? t('stepper.empty') : `${text}${o.unit ? ` ${o.unit}` : ''}`}`);
    minus.disabled = value !== null && value <= min;
    plus.disabled = value !== null && value >= max;
  }

  function change(dir) {
    const base = value === null ? (dir > 0 ? min : min) : value;
    const next = value === null && dir > 0 && min === 0 ? step : clamp(round(base + dir * step));
    if (next === value) return false;
    value = next;
    paint();
    o.onChange?.(value);
    return true;
  }

  // ── press and hold ──
  let holdTimer = null;
  let repeatTimer = null;
  let repeats = 0;
  let pointerStep = false;
  let beforePress = null;

  function stopHold(commit) {
    clearTimeout(holdTimer);
    clearTimeout(repeatTimer);
    holdTimer = null;
    repeatTimer = null;
    if (commit) o.onCommit?.(value);
  }

  function repeat(dir) {
    // Never go on counting on a control that is no longer on the screen (its release would never arrive).
    if (!root.isConnected) {
      stopHold(false);
      return;
    }
    repeats += 1;
    if (!change(dir)) {
      stopHold(false);
      return;
    }
    const delay = repeats < 6 ? 140 : repeats < 16 ? 80 : 45;
    repeatTimer = setTimeout(() => repeat(dir), delay);
  }

  function makeBtn(dir, iconName, label) {
    const btn = h('button', {
      type: 'button',
      class: ['stepper__btn', dir < 0 ? 'stepper__btn--minus' : 'stepper__btn--plus'],
      'aria-label': label,
      html: iconSvg(iconName, o.size === 'xl' ? 28 : 22),
    });
    btn.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      pointerStep = true;
      repeats = 0;
      beforePress = value;
      change(dir);
      try {
        btn.setPointerCapture(e.pointerId);
      } catch {
        /* not capturable */
      }
      holdTimer = setTimeout(() => repeat(dir), 420);
    });
    const end = () => {
      if (holdTimer !== null || repeatTimer !== null) stopHold(true);
    };
    // A press that turns into a scroll (iOS sends pointercancel) must not change the value.
    const cancel = () => {
      const pressed = holdTimer !== null || repeatTimer !== null;
      stopHold(false);
      if (pressed && value !== beforePress) {
        value = beforePress;
        paint();
        o.onChange?.(value);
      }
      pointerStep = false;
    };
    btn.addEventListener('pointerup', end);
    btn.addEventListener('pointercancel', cancel);
    btn.addEventListener('lostpointercapture', end);
    btn.addEventListener('contextmenu', (e) => e.preventDefault());
    btn.addEventListener('click', (e) => {
      if (e.detail !== 0 && pointerStep) {
        pointerStep = false;
        return;
      }
      pointerStep = false;
      if (change(dir)) o.onCommit?.(value);
    });
    return btn;
  }

  const minus = makeBtn(-1, 'minus', t('stepper.less', { label: o.label }));
  const plus = makeBtn(1, 'plus', t('stepper.more', { label: o.label }));

  // ── typing ──
  function startEdit() {
    if (editing) return;
    editing = true;
    input.value = value === null ? '' : fmtNum(value);
    input.hidden = false;
    valueBtn.hidden = true;
    input.focus();
    input.select();
  }

  function endEdit(commit) {
    if (!editing) return;
    if (!root.isConnected || renderState.replacing) commit = false;
    editing = false;
    if (commit) {
      const raw = input.value.trim();
      const typed = raw === '' ? null : parseNum(raw);
      const v = typed !== null && !o.decimal ? Math.round(typed) : typed; // reps are whole
      if (raw === '' || v !== null) {
        value = v === null ? null : clamp(round(v));
        paint();
        o.onChange?.(value);
        o.onCommit?.(value);
      }
    }
    input.hidden = true;
    valueBtn.hidden = false;
  }

  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      endEdit(true);
      valueBtn.focus();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      endEdit(false);
      valueBtn.focus();
    }
  });
  input.addEventListener('blur', () => endEdit(true));

  const root = h(
    'div',
    { class: ['stepper', `stepper--${o.size || 'm'}`], role: 'group', 'aria-label': o.label },
    minus,
    h('div', { class: 'stepper__mid' }, valueBtn, input),
    plus,
  );
  paint();
  root.setValue = (v) => {
    value = v ?? null;
    paint();
  };
  root.getValue = () => value;
  root.startEdit = startEdit;
  return root;
}

/**
 * Labelled number field (text input with a decimal keyboard, comma or dot accepted).
 * Commits on change (blur) and Enter; Esc restores the last committed value.
 * @param {object} o
 * @param {string} [o.label] visible label (omit and pass ariaLabel for a bare input)
 * @param {string} [o.ariaLabel]
 * @param {number|null} o.value
 * @param {boolean} [o.decimal=true]
 * @param {string} [o.suffix] unit shown inside the field ("kg")
 * @param {string} [o.placeholder]
 * @param {string} [o.fk] focus key
 * @param {string} [o.hint]
 * @param {string} [o.className]
 * @param {(v: number|null, input: HTMLInputElement) => void} o.onCommit
 * @param {(v: number|null) => void} [o.onInput]
 */
export function numberField(o) {
  let committed = o.value ?? null;
  const input = h('input', {
    class: 'input__control',
    type: 'text',
    inputmode: o.decimal === false ? 'numeric' : 'decimal',
    autocomplete: 'off',
    enterkeyhint: 'done',
    placeholder: o.placeholder || null,
    'aria-label': o.label ? null : o.ariaLabel || null,
    value: committed === null ? '' : fmtNum(committed),
    dataset: { fk: o.fk || null },
  });
  const commit = () => {
    if (!input.isConnected || renderState.replacing) return; // replaced by a re-render: the new input carries the typed value
    const raw = input.value.trim();
    const v = raw === '' ? null : parseNum(raw);
    if (raw !== '' && v === null) {
      input.setAttribute('aria-invalid', 'true');
      return;
    }
    input.removeAttribute('aria-invalid');
    if (v === committed) return;
    committed = v;
    o.onCommit(v, input);
  };
  input.addEventListener('change', commit);
  input.addEventListener('input', () => {
    input.removeAttribute('aria-invalid');
    o.onInput?.(input.value.trim() === '' ? null : parseNum(input.value));
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      commit();
      input.blur();
    } else if (e.key === 'Escape') {
      input.value = committed === null ? '' : fmtNum(committed);
      input.removeAttribute('aria-invalid');
      o.onInput?.(committed);
    }
  });
  const field = h(
    'span',
    { class: ['input', o.suffix && 'input--suffix'] },
    input,
    o.suffix ? h('span', { class: 'input__suffix', 'aria-hidden': 'true' }, o.suffix) : null,
  );
  if (!o.label) {
    if (o.className) field.classList.add(...o.className.split(' '));
    field.input = input;
    return field;
  }
  const wrap = h(
    'label',
    { class: ['field', o.className] },
    h('span', { class: 'field__label' }, o.label),
    field,
    o.hint ? h('span', { class: 'field__hint' }, o.hint) : null,
  );
  wrap.input = input;
  return wrap;
}
