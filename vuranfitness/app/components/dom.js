// Tiny DOM builder used by every screen. No framework: h() returns real elements.
//
//   h('button', { class: 'btn', onclick: fn, 'aria-label': 'x', dataset: { k: 'v' } }, 'Text', childEl)
//
// Props: class (string or array, falsy entries dropped), on<event> (listener), dataset, html (trusted
// constant markup only, used for icons), value / checked / disabled / hidden (set as properties),
// everything else as an attribute (false / null / undefined skip it, true sets an empty attribute).

/**
 * @param {string} tag
 * @param {Record<string, any>|null} [props]
 * @param {...any} children strings, numbers, nodes, arrays, null/false (skipped)
 * @returns {HTMLElement}
 */
export function h(tag, props, ...children) {
  const el = document.createElement(tag);
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v === undefined || v === null || v === false) continue;
      if (k === 'class') {
        const cls = Array.isArray(v) ? v.filter(Boolean).join(' ') : String(v);
        if (cls) el.className = cls;
      } else if (k === 'dataset') {
        for (const [dk, dv] of Object.entries(v)) if (dv !== undefined && dv !== null) el.dataset[dk] = String(dv);
      } else if (k === 'html') {
        el.innerHTML = v;
      } else if (k.startsWith('on') && typeof v === 'function') {
        el.addEventListener(k.slice(2).toLowerCase(), v);
      } else if (k === 'value' || k === 'checked' || k === 'disabled' || k === 'hidden' || k === 'selected') {
        el[k] = v;
      } else {
        el.setAttribute(k, v === true ? '' : String(v));
      }
    }
  }
  append(el, children);
  return el;
}

function append(el, children) {
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    if (Array.isArray(c)) append(el, c);
    else if (c instanceof Node) el.appendChild(c);
    else el.appendChild(document.createTextNode(String(c)));
  }
}

/** Replace all children of el. */
export function replaceChildren(el, ...children) {
  el.textContent = '';
  append(el, children);
  return el;
}

/** Debounce: the last call wins after `ms`. The returned fn has .flush() and .cancel(). */
export function debounce(fn, ms) {
  let timer = null;
  let lastArgs = null;
  const d = (...args) => {
    lastArgs = args;
    clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      fn(...lastArgs);
    }, ms);
  };
  d.flush = () => {
    if (timer) {
      clearTimeout(timer);
      timer = null;
      fn(...lastArgs);
    }
  };
  d.cancel = () => {
    clearTimeout(timer);
    timer = null;
  };
  return d;
}

let uid = 0;
/** Unique id for label/aria wiring. */
export function nextId(prefix = 'vf') {
  uid += 1;
  return `${prefix}-${uid}`;
}

/**
 * True while a screen re-render swaps the view. Chromium blurs (and fires change on) a focused input while it is
 * being removed and still connected; commit handlers check this flag so a replaced input never saves a
 * half-typed value (the new input receives that value and commits it itself).
 */
export const renderState = { replacing: false };
