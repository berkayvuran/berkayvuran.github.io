// Bottom sheet (phone) / centred dialog (desktop), with a confirm helper.
// Mounted on <body>, outside #app, so a screen re-render never removes an open sheet.
// Focus is trapped inside, Esc and the backdrop close it, focus returns to the opener.

import { h, nextId } from './dom.js';
import { iconSvg } from './icons.js';
import { t } from '../i18n.js';

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

const open = [];

/**
 * Open a sheet.
 * @param {{ title?: string, body?: Node|Node[], actions?: Node[], className?: string, onClose?: () => void,
 *           label?: string, initialFocus?: string }} opts  initialFocus = selector inside the sheet
 * @returns {{ el: HTMLElement, close: () => void }}
 */
export function openSheet(opts = {}) {
  const titleId = nextId('sheet-title');
  const opener = document.activeElement;
  let closed = false;

  const close = () => {
    if (closed) return;
    closed = true;
    document.removeEventListener('keydown', onKey, true);
    root.classList.add('sheet-root--out');
    const idx = open.indexOf(api);
    if (idx >= 0) open.splice(idx, 1);
    if (!open.length) document.documentElement.classList.remove('has-sheet');
    setTimeout(() => root.remove(), 180);
    // The opener may have been replaced by a re-render: find its twin by focus key or action.
    let back = opener && document.contains(opener) ? opener : null;
    if (!back && opener?.dataset) {
      const key = opener.dataset.fk ? `[data-fk="${CSS.escape(opener.dataset.fk)}"]` : opener.dataset.action ? `[data-action="${CSS.escape(opener.dataset.action)}"]` : null;
      back = key ? document.querySelector(key) : null;
    }
    if (back && typeof back.focus === 'function') back.focus({ preventScroll: true });
    opts.onClose?.();
  };

  const panel = h(
    'div',
    {
      class: ['sheet', opts.className],
      role: 'dialog',
      'aria-modal': 'true',
      'aria-labelledby': opts.title ? titleId : null,
      'aria-label': opts.title ? null : opts.label || null,
      tabindex: '-1',
    },
    h('div', { class: 'sheet__grip', 'aria-hidden': 'true' }),
    opts.title &&
      h(
        'div',
        { class: 'sheet__head' },
        h('h2', { class: 'sheet__title', id: titleId }, opts.title),
        h('button', { type: 'button', class: 'icon-btn sheet__close', 'aria-label': t('app.close'), html: iconSvg('close', 22), onclick: close }),
      ),
    h('div', { class: 'sheet__body' }, opts.body || null),
    opts.actions && opts.actions.length ? h('div', { class: 'sheet__actions' }, opts.actions) : null,
  );
  const root = h(
    'div',
    { class: 'sheet-root' },
    h('div', { class: 'sheet-backdrop', onclick: close, 'aria-hidden': 'true' }),
    panel,
  );

  function onKey(e) {
    if (open[open.length - 1] !== api) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close();
      return;
    }
    if (e.key === 'Tab') {
      const items = [...panel.querySelectorAll(FOCUSABLE)].filter((el) => el.offsetParent !== null || el === document.activeElement);
      if (!items.length) {
        e.preventDefault();
        panel.focus();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      if (e.shiftKey && (document.activeElement === first || document.activeElement === panel)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  }

  const api = { el: panel, close };
  open.push(api);
  document.addEventListener('keydown', onKey, true);
  document.documentElement.classList.add('has-sheet');
  document.body.appendChild(root);
  // Focus right away (a rAF can be delayed in a background tab and would then steal focus after closing).
  const target = (opts.initialFocus && panel.querySelector(opts.initialFocus)) || panel;
  target.focus({ preventScroll: true });
  return api;
}

/**
 * Confirmation dialog.
 * @param {{ title: string, body?: string, confirmText?: string, cancelText?: string, danger?: boolean }} opts
 * @returns {Promise<boolean>}
 */
export function confirmDialog(opts) {
  return new Promise((resolve) => {
    let result = false;
    const confirmBtn = h(
      'button',
      {
        type: 'button',
        class: ['btn', opts.danger ? 'btn--danger' : 'btn--primary'],
        'data-confirm': 'yes',
        onclick: () => {
          result = true;
          sheet.close();
        },
      },
      opts.confirmText || t('app.save'),
    );
    const cancelBtn = h(
      'button',
      { type: 'button', class: 'btn btn--secondary', 'data-confirm': 'no', onclick: () => sheet.close() },
      opts.cancelText || t('app.cancel'),
    );
    const sheet = openSheet({
      title: opts.title,
      className: 'sheet--confirm',
      body: opts.body ? h('p', { class: 'sheet__text' }, opts.body) : null,
      actions: [cancelBtn, confirmBtn],
      initialFocus: '[data-confirm="yes"]',
      onClose: () => resolve(result),
    });
  });
}

/** Close every open sheet (route change). */
export function closeAllSheets() {
  for (const s of [...open].reverse()) s.close();
}
