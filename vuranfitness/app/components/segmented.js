// Segmented control / chip switcher. Options are links (href) or buttons (onChange).
// The current option carries aria-current="page" (links) or aria-pressed="true" (buttons).

import { h } from './dom.js';

/**
 * @param {object} o
 * @param {string} o.label accessible name of the group
 * @param {{ value: string, label: string, href?: string, ariaLabel?: string, state?: string }[]} o.options
 * @param {string} o.value current value
 * @param {(v: string) => void} [o.onChange]
 * @param {string} [o.className]
 * @param {boolean} [o.scroll] horizontally scrollable chip row (keeps the current option in view)
 */
export function segmented(o) {
  const items = o.options.map((opt) => {
    const current = opt.value === o.value;
    const common = {
      class: ['seg__item', current && 'is-current', opt.state && `seg__item--${opt.state}`],
      'aria-label': opt.ariaLabel || null,
      dataset: { value: opt.value },
    };
    if (opt.href) {
      return h('a', { ...common, href: opt.href, 'aria-current': current ? 'page' : null }, opt.label);
    }
    return h(
      'button',
      { ...common, type: 'button', 'aria-pressed': current ? 'true' : 'false', onclick: () => o.onChange?.(opt.value) },
      opt.label,
    );
  });
  const root = h('div', { class: ['seg', o.scroll && 'seg--scroll', o.className], role: 'group', 'aria-label': o.label }, items);
  if (o.scroll) {
    requestAnimationFrame(() => {
      const cur = root.querySelector('.is-current');
      if (cur && root.scrollWidth > root.clientWidth) {
        root.scrollLeft = cur.offsetLeft - root.clientWidth / 2 + cur.clientWidth / 2;
      }
    });
  }
  return root;
}
