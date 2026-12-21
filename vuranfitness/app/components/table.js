// Table helpers. Tables live in a horizontally scrollable wrapper so wide sheets never break the phone layout.

import { h } from './dom.js';

/**
 * @param {object} o
 * @param {{ key: string, label: string|Node, className?: string, num?: boolean, scope?: string }[]} o.columns
 * @param {{ cells: Record<string, any>, className?: string, dataset?: object, head?: string }[]} o.rows
 *   head = key of the cell rendered as a row header (<th scope="row">)
 * @param {string} [o.caption] visually hidden caption
 * @param {string} [o.className]
 * @param {string} [o.label] accessible name of the scroll wrapper
 */
export function table(o) {
  const thead = h(
    'thead',
    null,
    h(
      'tr',
      null,
      o.columns.map((c) => h('th', { scope: 'col', class: [c.className, c.num && 'num'] }, c.label)),
    ),
  );
  const tbody = h(
    'tbody',
    null,
    o.rows.map((r) =>
      h(
        'tr',
        { class: r.className, dataset: r.dataset },
        o.columns.map((c) => {
          const v = r.cells[c.key];
          const tag = r.head === c.key ? 'th' : 'td';
          return h(tag, { class: [c.className, c.num && 'num'], scope: tag === 'th' ? 'row' : null }, v ?? '');
        }),
      ),
    ),
  );
  const tbl = h('table', { class: ['tbl', o.className] }, o.caption ? h('caption', { class: 'sr-only' }, o.caption) : null, thead, tbody);
  return h('div', { class: 'tbl-wrap', tabindex: '0', role: 'region', 'aria-label': o.label || o.caption || null }, tbl);
}
