// Exercise GIF: a lazy thumbnail button that opens a full-screen viewer.

import { h } from './dom.js';
import { iconSvg } from './icons.js';
import { openSheet } from './sheet.js';
import { gifFor } from '../gifs.js';
import { t } from '../i18n.js';

/**
 * Thumbnail for an exercise, or null when there is no GIF for it.
 * @param {string} name exercise name
 * @param {string} [className]
 */
export function gifThumb(name, className) {
  const url = gifFor(name);
  if (!url) return null;
  return h(
    'button',
    { type: 'button', class: ['gif-thumb', className], 'aria-label': t('workout.gifLabel', { name }), onclick: () => openGif(name, url) },
    // Not cached yet and no network (gym basement): no thumbnail rather than an empty box.
    h('img', { src: url, alt: '', loading: 'lazy', decoding: 'async', width: '96', height: '96', onerror: (e) => e.currentTarget.closest('.gif-thumb')?.remove() }),
  );
}

/** Full-screen viewer. */
export function openGif(name, url = gifFor(name)) {
  if (!url) return null;
  const sheet = openSheet({
    className: 'sheet--media',
    label: name,
    body: h(
      'figure',
      { class: 'gif-viewer' },
      h('img', { src: url, alt: name, class: 'gif-viewer__img' }),
      h('figcaption', { class: 'gif-viewer__cap' }, name),
      h('button', {
        type: 'button',
        class: 'icon-btn gif-viewer__close',
        'aria-label': t('app.close'),
        html: iconSvg('close', 24),
        onclick: () => sheet.close(),
      }),
    ),
  });
  return sheet;
}
