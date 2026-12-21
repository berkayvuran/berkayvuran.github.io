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
  // One <col class="tc-<key>"> per column: with table-layout: fixed the CSS gives every stacked table the same
  // column widths, so the A/B/C tables line up.
  const cols = h('colgroup', null, o.columns.map((c) => h('col', { class: `tc-${c.key}` })));
  const tbl = h('table', { class: ['tbl', o.className] }, o.caption ? h('caption', { class: 'sr-only' }, o.caption) : null, cols, thead, tbody);
  return scrollBox(tbl, o.label || o.caption || null);
}

/**
 * The box a table lives in: .tbl-wrap draws the card, the inner .tbl-scroll scrolls sideways (and is the keyboard
 * stop and the named region). watchOverflow() marks a scroller that hides columns on the right.
 * @param {Node} tbl
 * @param {string|null} label
 */
export function scrollBox(tbl, label) {
  return h('div', { class: 'tbl-wrap' }, h('div', { class: 'tbl-scroll', tabindex: '0', role: 'region', 'aria-label': label }, tbl));
}

let ro = null;
const SCROLLERS = '.tbl-scroll, .seg--scroll';

function markOverflow(el) {
  const more = el.scrollWidth - el.clientWidth > 1 && el.scrollLeft + el.clientWidth < el.scrollWidth - 1;
  el.classList.toggle('has-more', more);
}

/**
 * Gives every horizontal scroller on the page (tables, the week switcher) class has-more while content is hidden
 * past its right edge; the CSS fades that edge so the cut reads as "more this way". Call after each render.
 */
export function watchOverflow() {
  if (typeof ResizeObserver === 'function') {
    if (!ro) ro = new ResizeObserver((entries) => entries.forEach((e) => markOverflow(e.target)));
    ro.disconnect();
  }
  for (const el of document.querySelectorAll(SCROLLERS)) {
    markOverflow(el);
    ro?.observe(el);
    if (!el.dataset.overflowWatch) {
      el.dataset.overflowWatch = '1';
      el.addEventListener('scroll', () => markOverflow(el), { passive: true });
    }
  }
}
