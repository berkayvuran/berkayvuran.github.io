// Shared helpers for the E2E specs (not a spec itself: the runner only loads *.spec.mjs).
import { FIXTURE_PROGRAM } from '../fixtures/program.fixture.js';

export const MOCK = '/vuranfitness/app/data-mock.js';
export const appUrl = (base, hash = '') => `${base}/vuranfitness/?mock=1${hash}`;

export function expect(cond, msg) {
  if (!cond) throw new Error(`expectation failed: ${msg}`);
}

/** The fixture program with every start weight and test removed (first run). */
export function emptyProgram() {
  const p = JSON.parse(JSON.stringify(FIXTURE_PROGRAM));
  for (const s of p.config.slots) {
    s.startWeightKg = null;
    s.startWeightManual = false;
    s.test = { weightKg: null, reps: null };
  }
  return p;
}

/** The fixture program, started, but with nothing known about one exercise's weight. */
export function programWithoutWeight(code) {
  const p = JSON.parse(JSON.stringify(FIXTURE_PROGRAM));
  Object.assign(p.config.slots.find((s) => s.code === code), { startWeightKg: null, startWeightManual: false, test: { weightKg: null, reps: null } });
  return p;
}

/**
 * Fresh, independent app state: clear storage on the origin, reset the mock (optionally with another program and
 * seeded history), optionally sign in, then reload on `hash` and wait for the screen.
 * The workout screen opens in the set list ("vf.workoutView" = "list") unless `view: 'focus'` asks for the player.
 */
export async function fresh(page, base, { program, history, signIn = true, hash = '#/home', waitFor, view = 'list' } = {}) {
  await page.goto(appUrl(base, '#/login'));
  await page.waitForSelector('.layout');
  await page.evaluate(
    async ({ mock, program, history, signIn, view }) => {
      localStorage.clear();
      sessionStorage.clear();
      if (view !== 'focus') localStorage.setItem('vf.workoutView', 'list');
      const m = await import(mock);
      m.__mock.reset(program ? { program } : {});
      if (history) m.__mock.seedHistory(history);
      if (signIn) await m.auth.signIn('owner@example.com', 'test');
    },
    { mock: MOCK, program: program || null, history: history || null, signIn, view },
  );
  await page.evaluate((h) => {
    history.replaceState(null, '', `${location.pathname}${location.search}${h}`);
  }, hash);
  await page.reload();
  await page.waitForSelector(waitFor || '.layout[data-route]');
  await page.waitForFunction(() => !document.querySelector('.boot'));
}

/** Mock state from inside the page. */
export function mockState(page) {
  return page.evaluate(async (mock) => (await import(mock)).__mock.state(), MOCK);
}

/** Text content helper. */
export async function text(page, selector) {
  return (await page.locator(selector).first().textContent())?.trim() ?? '';
}

/** Click the confirm button of an open dialog. */
export async function confirm(page) {
  await page.locator('.sheet [data-confirm="yes"]').click();
  await page.waitForSelector('.sheet-root', { state: 'detached' });
}

/** Sets of history for weeks 1..n of the fixture (A, B, C all finished), good enough for charts. */
export function historyWeeks(n) {
  const workouts = [];
  const sets = [];
  const slotsByWorkout = { A: ['A1', 'A2', 'A3', 'A4', 'A6'], B: ['B1', 'B2', 'B3', 'B5', 'B6'], C: ['C1', 'C2', 'C3', 'C4', 'C5'] };
  const base = { A1: 50, A2: 50, A3: 35, A4: 25, A6: 15, B1: 65, B2: 37.5, B3: 25, B5: 10, B6: 17.5, C1: 30, C2: 47.5, C3: 12.5, C4: 22.5, C5: 32.5 };
  for (let w = 1; w <= n; w++) {
    for (const code of ['A', 'B', 'C']) {
      const day = String(w).padStart(2, '0');
      workouts.push({ week_no: w, workout_code: code, started_at: `2026-10-${day}T08:00:00Z`, finished_at: `2026-10-${day}T09:00:00Z`, skipped: false });
      for (const slot of slotsByWorkout[code]) {
        const kg = base[slot] + (w - 1) * 2.5;
        for (let s = 1; s <= 3; s++) sets.push({ week_no: w, workout_code: code, slot_code: slot, set_no: s, weight_kg: kg, reps: 8 + (w % 3) });
      }
    }
  }
  return { workouts, sets, bodyWeights: Array.from({ length: n }, (_, i) => ({ week_no: i + 1, weight_kg: 84 - i * 0.6, measured_on: `2026-10-${String(i + 1).padStart(2, '0')}` })) };
}

/** Wait until the data layer's queue is empty (all writes reached the mock db). */
export async function waitSynced(page, timeout = 8000) {
  const end = Date.now() + timeout;
  for (;;) {
    const n = await page.evaluate(async (mock) => (await import(mock)).sync.pending(), MOCK);
    if (n === 0) return;
    if (Date.now() > end) throw new Error(`queue still has ${n} item(s)`);
    await page.waitForTimeout(50);
  }
}

/** Run a background refresh now (no throttle) and return its outcome: our own writes read back are 'unchanged'. */
export function refreshNow(page) {
  return page.evaluate(async () => (await import('/vuranfitness/app/actions.js')).refresh());
}
