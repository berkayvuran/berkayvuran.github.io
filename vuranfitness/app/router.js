// Hash router. Routes are the only navigation primitive in the app.
//   #/login  #/setup  #/home  #/workout/:code  #/program  #/progress  #/week/:n  #/settings
// `code` is A | B | C | R1 | R2 ; `n` is 1..13 (13 = rest week).

const ROUTES = [
  { name: 'login', re: /^\/login\/?$/ },
  { name: 'setup', re: /^\/setup\/?$/ },
  { name: 'home', re: /^\/home\/?$/ },
  { name: 'workout', re: /^\/workout\/(A|B|C|R1|R2)\/?$/, params: ['code'] },
  { name: 'program', re: /^\/program\/?$/ },
  { name: 'progress', re: /^\/progress\/?$/ },
  { name: 'week', re: /^\/week\/(\d{1,2})\/?$/, params: ['n'], coerce: { n: Number } },
  { name: 'settings', re: /^\/settings\/?$/ },
];

export const DEFAULT_ROUTE = '/home';

/** Parse a location hash ("#/week/3") into { name, params, path }. Unknown → null. */
export function parseHash(hash) {
  const path = (hash || '').replace(/^#/, '') || DEFAULT_ROUTE;
  for (const r of ROUTES) {
    const m = r.re.exec(path);
    if (!m) continue;
    const params = {};
    (r.params || []).forEach((p, i) => {
      const raw = decodeURIComponent(m[i + 1]);
      params[p] = r.coerce && r.coerce[p] ? r.coerce[p](raw) : raw;
    });
    return { name: r.name, params, path };
  }
  return null;
}

export function current() {
  return parseHash(location.hash);
}

/** Navigate to a path such as "/workout/A". replace:true does not add a history entry. */
export function navigate(path, { replace = false } = {}) {
  const target = `#${path.startsWith('/') ? path : `/${path}`}`;
  if (location.hash === target) return;
  if (replace) {
    const url = `${location.pathname}${location.search}${target}`;
    history.replaceState(null, '', url);
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  } else {
    location.hash = target;
  }
}

/** Subscribe to route changes; fires immediately with the current route. Returns an unsubscribe fn. */
export function onRoute(cb) {
  const handler = () => cb(current() || parseHash(DEFAULT_ROUTE));
  window.addEventListener('hashchange', handler);
  handler();
  return () => window.removeEventListener('hashchange', handler);
}

export function href(path) {
  return `#${path.startsWith('/') ? path : `/${path}`}`;
}
