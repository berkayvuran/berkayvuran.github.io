// Toasts: short messages at the bottom (phone) / bottom right (desktop). Errors stay longer.
// Mounted in #toasts (outside #app) so screen re-renders never remove them.

import { h } from './dom.js';
import { iconSvg } from './icons.js';
import { t } from '../i18n.js';

function container() {
  let c = document.getElementById('toasts');
  if (!c) {
    c = h('div', { id: 'toasts', class: 'toasts', 'aria-live': 'assertive' });
    document.body.appendChild(c);
  }
  return c;
}

/**
 * Show a toast.
 * @param {string} message
 * @param {{ kind?: 'info'|'success'|'error', action?: { label: string, onClick: () => void }, duration?: number, id?: string }} [opts]
 *   duration 0 = stays until dismissed. id: a toast with the same id replaces the previous one.
 * @returns {{ close: () => void, el: HTMLElement }}
 */
export function toast(message, opts = {}) {
  const { kind = 'info', action, id } = opts;
  const duration = opts.duration ?? (action ? 0 : kind === 'error' ? 7000 : 3200);
  const c = container();
  if (id) c.querySelector(`[data-toast-id="${CSS.escape(id)}"]`)?.remove();
  let timer = null;
  const close = () => {
    clearTimeout(timer);
    el.classList.add('toast--out');
    setTimeout(() => el.remove(), 200);
  };
  const el = h(
    'div',
    { class: ['toast', `toast--${kind}`], role: kind === 'error' ? 'alert' : 'status', dataset: { toastId: id } },
    h('span', { class: 'toast__msg' }, message),
    action &&
      h(
        'button',
        {
          type: 'button',
          class: 'toast__action',
          onclick: () => {
            close();
            action.onClick();
          },
        },
        action.label,
      ),
    h('button', { type: 'button', class: 'toast__close', 'aria-label': t('app.close'), html: iconSvg('close', 18), onclick: close }),
  );
  c.appendChild(el);
  // Keep at most 3 on screen.
  const all = c.querySelectorAll('.toast:not(.toast--out)');
  if (all.length > 3) all[0].remove();
  if (duration > 0) timer = setTimeout(close, duration);
  return { close, el };
}

/** Error toast from an Error or a string (errors are shown, never hidden). */
export function toastError(err) {
  const msg = typeof err === 'string' ? err : err?.message || String(err);
  return toast(msg, { kind: 'error' });
}
