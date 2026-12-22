// Data layer tests against the in-memory mock (which runs the real queue / coalescing / cache code of data.js).
// Run (from the repo root): node --test 'vuranfitness/tests/*.test.mjs'

import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

// ── Web Storage shim (must exist before the modules load) ─────────────────────────────────────────────────────
class MemoryStorage {
  #m = new Map();
  get length() {
    return this.#m.size;
  }
  key(i) {
    return [...this.#m.keys()][i] ?? null;
  }
  getItem(k) {
    return this.#m.has(String(k)) ? this.#m.get(String(k)) : null;
  }
  setItem(k, v) {
    this.#m.set(String(k), String(v));
  }
  removeItem(k) {
    this.#m.delete(String(k));
  }
  clear() {
    this.#m.clear();
  }
}
globalThis.localStorage = new MemoryStorage();
globalThis.sessionStorage = new MemoryStorage();

const data = await import('../app/data-mock.js');
const { createDataLayer } = await import('../app/data.js');
const fixtureModule = await import('./fixtures/program.fixture.js');
const { auth, programs, workouts, sets, overrides, bodyWeights, settings, sync, loadSnapshot, __mock } = data;

// Local stub, used only while the shared fixture does not export FIXTURE_PROGRAM yet.
const STUB_PROGRAM = {
  id: '11111111-1111-4111-8111-111111111111',
  name: 'Stub',
  cycle_no: 1,
  status: 'active',
  config: {
    version: 1,
    weeks: 12,
    slots: [
      { code: 'X1', workout: 'A', group: 'G1', exercise: 'Lift One', scheme: '4x5+', bodyweight: false,
        test: { weightKg: 50, reps: 5 }, startWeightKg: null, startWeightManual: false },
      { code: 'X2', workout: 'A', group: 'G4', exercise: 'Hold', scheme: '3xmax', bodyweight: true,
        test: { weightKg: null, reps: null }, startWeightKg: null, startWeightManual: false },
    ],
    rest: [],
    restSeconds: { G1: 120, G2: 90, G3: 60, G4: 60, warmup: 30 },
  },
};
const PROGRAM = fixtureModule.FIXTURE_PROGRAM ?? STUB_PROGRAM;
const PID = PROGRAM.id;
const W = { program_id: PID, week_no: 1, workout_code: 'A' };
const setRow = (set_no, reps, weight_kg = 40, slot_code = 'S1') => ({ ...W, slot_code, set_no, reps, weight_kg });

async function signedIn() {
  await auth.signIn('owner@example.com', 'test');
}

beforeEach(() => {
  __mock.reset({ program: PROGRAM });
  __mock.setLatency(2);
});

test('surface: named exports and default export match', () => {
  for (const name of ['auth', 'programs', 'workouts', 'sets', 'overrides', 'bodyWeights', 'settings', 'sync', 'loadSnapshot']) {
    assert.ok(data[name], `missing export ${name}`);
    assert.equal(data.default[name], data[name], `default.${name} differs`);
  }
  assert.equal(typeof data.isNetworkError, 'function');
});

test('sign-in gate: wrong password rejected in Turkish, reads need a session, password "test" works', async () => {
  assert.equal(await auth.session(), null);
  await assert.rejects(auth.signIn('owner@example.com', 'wrong'), { message: 'E-posta veya şifre hatalı' });
  await assert.rejects(programs.getActive(), (err) => err.status === 401);

  const events = [];
  const off = auth.onChange((session, event) => events.push([event, !!session]));
  const session = await auth.signIn('owner@example.com', 'test');
  assert.equal(session.user.email, 'owner@example.com');
  assert.equal((await auth.session()).user.id, __mock.userId);
  assert.ok(sessionStorage.getItem('vf.mock.session'));

  const program = await programs.getActive();
  assert.equal(program.id, PID);
  assert.equal(program.status, 'active');

  await auth.signOut();
  assert.equal(await auth.session(), null);
  await new Promise((r) => setTimeout(r, 5));
  off();
  assert.deepEqual(events, [['SIGNED_IN', true], ['SIGNED_OUT', false]]);
});

test('workouts.upsert then sets.upsert is idempotent on the natural key', async () => {
  await signedIn();
  const started = '2026-12-21T08:00:00.000Z';
  await workouts.upsert({ ...W, started_at: started });
  await sets.upsert([setRow(1, 5), setRow(2, 5)]);
  await sets.upsert([setRow(1, 6), setRow(2, 5)]); // same keys again
  await workouts.upsert({ ...W, finished_at: '2026-12-21T09:00:00.000Z' }); // partial: keeps started_at

  const { db } = __mock.state();
  assert.equal(db.workouts.length, 1);
  assert.equal(db.workouts[0].started_at, started, 'partial upsert must not clear started_at');
  assert.equal(db.workouts[0].finished_at, '2026-12-21T09:00:00.000Z');
  assert.equal(db.set_logs.length, 2);
  assert.equal(db.set_logs.find((s) => s.set_no === 1).reps, 6);
  assert.equal(sync.pending(), 0);
  assert.equal(sync.status(), 'online');
});

test('sets.upsert creates the missing workout row first (composite FK)', async () => {
  await signedIn();
  const [saved] = await sets.upsert(setRow(1, 8, 30, 'S2'));
  assert.equal(saved.reps, 8);
  assert.ok(saved.logged_at, 'logged_at stamped');
  const { db } = __mock.state();
  assert.equal(db.workouts.length, 1);
  assert.equal(db.workouts[0].started_at, null);
  assert.equal(db.set_logs.length, 1);
});

test('a non-network error rejects the caller with the server message and is not retried', async () => {
  await signedIn();
  await assert.rejects(sets.upsert(setRow(1, -1)), /violates check constraint/);
  assert.equal(sync.pending(), 0);
  assert.equal(__mock.state().db.set_logs.length, 0);
  await assert.rejects(workouts.upsert({ program_id: PID, week_no: 1 }), /workout_code/); // missing key field
});

test('offline: writes queue, coalesce by key, resolve without hanging, and reads overlay the queue', async () => {
  await signedIn();
  await loadSnapshot(PID); // warm the read caches while online
  await programs.getActive();
  const changes = [];
  const off = sync.onChange((info) => changes.push(info.status));

  await __mock.setOffline(true);
  assert.equal(sync.status(), 'offline');

  await workouts.upsert({ ...W, started_at: '2026-12-21T08:00:00.000Z' });
  await sets.upsert([setRow(1, 5), setRow(2, 5), setRow(3, 5)]);
  await sets.upsert(setRow(1, 7)); // newer upsert of the same key replaces the older one
  await sets.remove({ ...W, slot_code: 'S1', set_no: 3 }); // remove drops the pending upsert
  await workouts.upsert({ ...W, finished_at: '2026-12-21T09:00:00.000Z' }); // merges into the pending workout

  const queue = __mock.state().queue;
  assert.equal(sync.pending(), 4, JSON.stringify(queue.map((q) => [q.key, q.op])));
  assert.deepEqual(
    queue.map((q) => q.op),
    ['upsert', 'upsert', 'upsert', 'remove'],
  );
  assert.equal(queue[0].row.started_at, '2026-12-21T08:00:00.000Z');
  assert.equal(queue[0].row.finished_at, '2026-12-21T09:00:00.000Z');
  assert.equal(queue.find((q) => q.row.set_no === 1).row.reps, 7);
  assert.ok(localStorage.getItem('vf.mock.queue'), 'queue persisted');
  assert.equal(localStorage.getItem('vf.queue'), null, 'mock never touches the real queue');
  assert.equal(__mock.state().db.set_logs.length, 0, 'nothing reached the server');

  const snap = await loadSnapshot(PID);
  assert.equal(snap.fromCache, true);
  assert.deepEqual(snap.sets.map((s) => [s.set_no, s.reps]), [[1, 7], [2, 5]]);
  assert.equal(snap.workouts.length, 1);
  assert.equal(snap.workouts[0].finished_at, '2026-12-21T09:00:00.000Z');

  const program = await programs.getActive();
  assert.equal(program.fromCache, true);
  assert.equal(program.id, PID);
  off();
  assert.ok(changes.includes('offline'));
});

test('back online: flush delivers the queue once, in FK order, with no duplicates', async () => {
  await signedIn();
  await __mock.setOffline(true);
  await sets.upsert([setRow(1, 5), setRow(2, 5)]); // workout row only implied (ensure)
  await sets.upsert(setRow(2, 6));
  await workouts.upsert({ ...W, started_at: '2026-12-21T08:00:00.000Z' });
  assert.equal(sync.pending(), 3);

  const result = await __mock.setOffline(false);
  assert.deepEqual(result.errors, []);
  assert.equal(sync.pending(), 0);
  assert.equal(sync.status(), 'online');

  await sync.flush(); // a second flush has nothing to send
  const { db } = __mock.state();
  assert.equal(db.workouts.length, 1);
  assert.equal(db.workouts[0].started_at, '2026-12-21T08:00:00.000Z');
  assert.equal(db.set_logs.length, 2);
  assert.equal(db.set_logs.find((s) => s.set_no === 2).reps, 6);

  const snap = await loadSnapshot(PID);
  assert.equal(snap.fromCache, false);
  assert.equal(snap.sets.length, 2);
});

test('remove() deletes by primary key on every repository', async () => {
  await signedIn();
  await sets.upsert([setRow(1, 5), setRow(2, 5)]);
  await overrides.upsert({ program_id: PID, week_no: 2, slot_code: 'S1', weight_kg: 42.5 });
  await bodyWeights.upsert({ program_id: PID, week_no: 1, weight_kg: 80.4 });

  await sets.remove({ ...W, slot_code: 'S1', set_no: 2 });
  await overrides.remove({ program_id: PID, week_no: 2, slot_code: 'S1' });
  await bodyWeights.remove({ program_id: PID, week_no: 1 });

  const { db } = __mock.state();
  assert.deepEqual(db.set_logs.map((s) => s.set_no), [1]);
  assert.equal(db.weight_overrides.length, 0);
  assert.equal(db.body_weights.length, 0);
  await assert.rejects(sets.remove({ ...W, slot_code: 'S1' }), /set_no/);
});

test('startNewCycle completes the old program and starts cycle_no + 1 with the given slots', async () => {
  await signedIn();
  const old = await programs.getActive();
  const weighted = old.config.slots.find((s) => !s.bodyweight);
  const slots = old.config.slots.map((s) =>
    s.code === weighted.code ? { ...s, startWeightKg: 47.5, startWeightManual: false, test: { weightKg: 60, reps: 8 } } : s,
  );
  const fresh = await programs.startNewCycle(old, slots);

  assert.notEqual(fresh.id, old.id);
  assert.equal(fresh.cycle_no, old.cycle_no + 1);
  assert.equal(fresh.status, 'active');
  assert.equal(fresh.config.slots.length, old.config.slots.length);
  const slot = fresh.config.slots.find((s) => s.code === weighted.code);
  assert.equal(slot.startWeightKg, 47.5);
  assert.equal(slot.startWeightManual, false);
  assert.deepEqual(slot.test, { weightKg: 60, reps: 8 });
  // The slots are stored as a copy.
  slots.find((s) => s.code === weighted.code).startWeightKg = 999;
  assert.equal(fresh.config.slots.find((s) => s.code === weighted.code).startWeightKg, 47.5);

  const { db } = __mock.state();
  assert.equal(db.programs.length, 2);
  assert.equal(db.programs.find((p) => p.id === old.id).status, 'completed');
  assert.equal(db.programs.filter((p) => p.status === 'active').length, 1);
  assert.equal((await programs.getActive()).id, fresh.id);
  // The completed cycle keeps its own slots.
  assert.deepEqual(db.programs.find((p) => p.id === old.id).config.slots, old.config.slots);
});

test('startNewCycle without slots copies them verbatim (start weights, manual flags and tests kept)', async () => {
  await signedIn();
  const old = await programs.getActive();
  const fresh = await programs.startNewCycle(old);
  assert.equal(fresh.cycle_no, old.cycle_no + 1);
  assert.deepEqual(fresh.config.slots, old.config.slots);
});

test('loadSnapshot shape, cache and settings round trip', async () => {
  await signedIn();
  __mock.seedHistory({
    sets: [setRow(1, 5), setRow(2, 4)],
    overrides: [{ week_no: 2, slot_code: 'S1', weight_kg: 45 }],
    bodyWeights: [{ week_no: 1, weight_kg: 81 }],
  });
  const snap = await loadSnapshot(PID);
  assert.deepEqual(Object.keys(snap).sort(), ['bodyWeights', 'fromCache', 'overrides', 'savedAt', 'sets', 'workouts']);
  assert.equal(snap.fromCache, false);
  assert.equal(snap.workouts.length, 1);
  assert.equal(snap.sets.length, 2);
  for (const f of ['program_id', 'week_no', 'workout_code', 'slot_code', 'set_no', 'weight_kg', 'reps', 'note', 'logged_at']) {
    assert.ok(f in snap.sets[0], `set row has ${f}`);
  }
  assert.equal(snap.overrides[0].weight_kg, 45);
  assert.equal(snap.bodyWeights[0].weight_kg, 81);
  const cached = JSON.parse(localStorage.getItem('vf.mock.snapshot'));
  assert.equal(cached.programId, PID);
  assert.ok(cached.savedAt);

  // offline with no cache for another program: the network error surfaces
  await __mock.setOffline(true);
  await assert.rejects(loadSnapshot('22222222-2222-4222-8222-222222222222'), (err) => data.isNetworkError(err));
  await __mock.setOffline(false);

  assert.deepEqual(await settings.get(), {});
  await settings.save({ sound: false, goals: { bodyWeightKg: 78, oneRM: {} } });
  assert.equal((await settings.get()).sound, false);
  assert.equal(__mock.state().db.settings.length, 1);
});

test('isNetworkError classifies Supabase shapes', () => {
  const { isNetworkError } = data;
  assert.equal(isNetworkError(new TypeError('Failed to fetch')), true);
  assert.equal(isNetworkError({ message: 'TypeError: Load failed', status: 0 }), true);
  assert.equal(isNetworkError({ message: 'upstream', status: 503 }), true);
  assert.equal(isNetworkError({ message: 'new row violates row-level security policy', status: 403 }), false);
  assert.equal(isNetworkError(null), false);
});

// ── Read caches follow successful writes (offline relaunch) ─────────────────────────────────────────────────────

const offlineFail = () => Promise.reject(new Error('offline stub: no network call expected'));
/** Adapter of a relaunched app with no network: every read must come from the persisted caches. */
const offlineAdapter = {
  isOnline: () => false,
  upsert: offlineFail,
  remove: offlineFail,
  list: offlineFail,
  activeProgram: offlineFail,
  getSettings: offlineFail,
  auth: { signIn: offlineFail, signOut: async () => {}, session: async () => null, onChange: () => () => {} },
};
/** A new data layer instance on the same storage as the mock, with the network gone ("relaunch the PWA offline"). */
const relaunchOffline = (prefix = 'vf.mock.') => createDataLayer(offlineAdapter, { prefix, listen: false });

test('cache: sets and a finished workout logged online survive an offline relaunch', async () => {
  await signedIn();
  await programs.getActive();
  const boot = await loadSnapshot(PID); // boot-time cache: no sets yet
  assert.equal(boot.sets.length, 0);

  await sets.upsert([setRow(1, 5), setRow(2, 5)]);
  await workouts.upsert({ ...W, finished_at: '2026-12-21T09:00:00.000Z' });
  assert.equal(sync.pending(), 0, 'everything reached the server');

  const app = relaunchOffline();
  assert.equal(app.sync.pending(), 0);
  const snap = await app.loadSnapshot(PID);
  assert.equal(snap.fromCache, true);
  assert.deepEqual(snap.sets.map((s) => [s.set_no, s.reps]), [[1, 5], [2, 5]]);
  assert.equal(snap.workouts.length, 1);
  assert.equal(snap.workouts[0].finished_at, '2026-12-21T09:00:00.000Z', 'finished workout must not show as open');
  assert.ok(snap.sets[0].logged_at, 'server row (with logged_at) cached');
});

test('cache: programs.save online, offline relaunch returns the saved config', async () => {
  await signedIn();
  const program = await programs.getActive();
  const config = structuredClone(program.config);
  config.restSeconds = { ...config.restSeconds, G1: 151 };
  await programs.save({ ...program, config });

  const app = relaunchOffline();
  const cached = await app.programs.getActive();
  assert.equal(cached.fromCache, true);
  assert.equal(cached.id, PID);
  assert.equal(cached.config.restSeconds.G1, 151);
});

test('cache: startNewCycle online, offline relaunch returns the new cycle', async () => {
  await signedIn();
  const old = await programs.getActive();
  await loadSnapshot(PID);
  const fresh = await programs.startNewCycle(old);

  const app = relaunchOffline();
  const cached = await app.programs.getActive();
  assert.equal(cached.fromCache, true);
  assert.equal(cached.id, fresh.id);
  assert.equal(cached.cycle_no, old.cycle_no + 1);
  assert.equal(cached.status, 'active');
  // The old program's snapshot is left as it was (no rows of the new program are known yet).
  const oldSnap = await app.loadSnapshot(PID);
  assert.equal(oldSnap.fromCache, true);
});

test('cache: a write queued offline and flushed later lands in the cache', async () => {
  await signedIn();
  await programs.getActive();
  await loadSnapshot(PID);

  await __mock.setOffline(true);
  await sets.upsert(setRow(1, 9));
  await overrides.upsert({ program_id: PID, week_no: 2, slot_code: 'S1', weight_kg: 42.5 });
  await settings.save({ sound: false });
  assert.equal(sync.pending(), 4); // ensure workout + set + override + settings
  const result = await __mock.setOffline(false);
  assert.deepEqual(result.errors, []);
  assert.equal(sync.pending(), 0);

  const app = relaunchOffline();
  assert.equal(app.sync.pending(), 0, 'nothing left to overlay: the data must come from the cache');
  const snap = await app.loadSnapshot(PID);
  assert.equal(snap.fromCache, true);
  assert.deepEqual(snap.sets.map((s) => [s.set_no, s.reps]), [[1, 9]]);
  assert.equal(snap.workouts.length, 1, 'the ensured workout row is cached');
  assert.equal(snap.overrides[0].weight_kg, 42.5);
  assert.deepEqual(await app.settings.get(), { sound: false });
});

test('cache: remove() removes the row from the cache', async () => {
  await signedIn();
  await programs.getActive();
  await loadSnapshot(PID);
  await sets.upsert([setRow(1, 5), setRow(2, 5)]);
  await overrides.upsert({ program_id: PID, week_no: 2, slot_code: 'S1', weight_kg: 42.5 });
  await bodyWeights.upsert({ program_id: PID, week_no: 1, weight_kg: 80.4 });
  await sets.remove({ ...W, slot_code: 'S1', set_no: 2 });
  await overrides.remove({ program_id: PID, week_no: 2, slot_code: 'S1' });

  const app = relaunchOffline();
  const snap = await app.loadSnapshot(PID);
  assert.equal(snap.fromCache, true);
  assert.deepEqual(snap.sets.map((s) => s.set_no), [1]);
  assert.equal(snap.overrides.length, 0);
  assert.equal(snap.bodyWeights[0].weight_kg, 80.4);
});

test('cache: writes for another program do not touch the cached snapshot', async () => {
  await signedIn();
  await programs.getActive();
  await loadSnapshot(PID);
  const other = '22222222-2222-4222-8222-222222222222';
  await programs.save({ id: other, name: 'Old', cycle_no: 0, status: 'archived', config: PROGRAM.config });
  await bodyWeights.upsert({ program_id: other, week_no: 1, weight_kg: 70 });
  const cached = JSON.parse(localStorage.getItem('vf.mock.snapshot'));
  assert.equal(cached.programId, PID);
  assert.equal(cached.bodyWeights.length, 0);
  assert.equal((await relaunchOffline().programs.getActive()).id, PID, 'an archived program never replaces the active one');
});

test('refresh: online returns fresh data; offline returns the cache with fromCache and never throws', async () => {
  // Small in-memory adapter: refresh is not part of the mock module's exports.
  let online = true;
  const net = (v) => (online ? Promise.resolve(structuredClone(v)) : Promise.reject(new TypeError('Failed to fetch')));
  const program = { ...PROGRAM, status: 'active' };
  const rows = { workouts: [{ ...W, finished_at: null }], set_logs: [{ ...setRow(1, 5), logged_at: 't' }], weight_overrides: [], body_weights: [] };
  const adapter = {
    isOnline: () => online,
    upsert: (table, r) => (online ? Promise.resolve(r) : net()),
    remove: () => net(),
    list: (table) => net(rows[table]),
    activeProgram: () => net(program),
    getSettings: () => net({ data: { sound: true } }),
    auth: offlineAdapter.auth,
  };
  const app = createDataLayer(adapter, { prefix: 'vf.refresh.', listen: false });
  for (const k of ['queue', 'snapshot', 'program', 'settings']) localStorage.removeItem(`vf.refresh.${k}`);

  const live = await app.refresh(PID);
  assert.equal(live.fromCache, false);
  assert.equal(live.program.id, PID);
  assert.equal(live.snapshot.fromCache, false);
  assert.equal(live.snapshot.sets.length, 1);
  assert.deepEqual(live.settings, { sound: true });

  online = false;
  const cached = await app.refresh(PID);
  assert.equal(cached.fromCache, true);
  assert.equal(cached.program.id, PID);
  assert.equal(cached.snapshot.sets.length, 1);
  assert.deepEqual(cached.settings, { sound: true });

  // Online but the request fails on the network: still no throw.
  online = true;
  adapter.activeProgram = () => Promise.reject(new TypeError('Failed to fetch'));
  adapter.list = () => Promise.reject(new TypeError('Failed to fetch'));
  adapter.getSettings = () => Promise.reject(new TypeError('Failed to fetch'));
  const failed = await app.refresh(PID);
  assert.equal(failed.fromCache, true);
  assert.equal(failed.program.id, PID);
  assert.equal(failed.snapshot.sets.length, 1);

  // Nothing cached at all: parts are null, no throw.
  const empty = await relaunchOffline().refresh('33333333-3333-4333-8333-333333333333');
  assert.equal(empty.fromCache, true);
  assert.equal(empty.snapshot, null);
});

test('cache: a write accepted while loadSnapshot is in flight is not lost from the cache', async () => {
  const pendingLists = [];
  const adapter = {
    isOnline: () => true,
    upsert: async (table, rows) => structuredClone(rows), // the server echoes the rows
    remove: async () => {},
    list: () => new Promise((resolve) => pendingLists.push(resolve)), // answered by hand below
    activeProgram: async () => null,
    getSettings: async () => null,
    auth: offlineAdapter.auth,
  };
  for (const k of ['queue', 'snapshot', 'program', 'settings']) localStorage.removeItem(`vf.race.${k}`);
  const app = createDataLayer(adapter, { prefix: 'vf.race.', listen: false });

  const reading = app.loadSnapshot(PID); // empty cache, request in flight
  await app.sets.upsert(setRow(1, 5)); // accepted by the server before the read answers
  assert.equal(app.sync.pending(), 0);
  for (const resolve of pendingLists) resolve([]); // the response predates the write
  const snap = await reading;
  assert.deepEqual(snap.sets.map((s) => s.set_no), [1], 'returned data includes the write');

  const cached = await relaunchOffline('vf.race.').loadSnapshot(PID);
  assert.equal(cached.fromCache, true);
  assert.deepEqual(cached.sets.map((s) => [s.set_no, s.reps]), [[1, 5]]);
  assert.equal(cached.workouts.length, 1);
});

// ── a connection that never answers ──

test('start-up on a hanging connection shows the cached copy after a short wait, not an endless splash', async () => {
  const hang = () => new Promise(() => {});
  const program = { ...PROGRAM, id: 'p1' };
  localStorage.setItem('vf.hang.program', JSON.stringify({ program, savedAt: 'x' }));
  localStorage.setItem('vf.hang.snapshot', JSON.stringify({ programId: 'p1', savedAt: 'x', workouts: [], sets: [], overrides: [], bodyWeights: [] }));
  localStorage.setItem('vf.hang.settings', JSON.stringify({ data: { sound: false }, savedAt: 'x' }));
  const app = createDataLayer(
    { isOnline: () => true, upsert: hang, remove: hang, list: hang, activeProgram: hang, getSettings: hang, auth: { session: async () => ({ offline: false }), onChange: () => () => {} } },
    { prefix: 'vf.hang.', listen: false, startWaitMs: 60 },
  );
  const t0 = Date.now();
  const got = await app.programs.getActive();
  assert.equal(got.id, 'p1');
  assert.equal(got.fromCache, true);
  const [snap, settings] = await Promise.all([app.loadSnapshot('p1'), app.settings.get()]);
  assert.equal(snap.fromCache, true);
  assert.equal(settings.sound, false);
  assert.ok(Date.now() - t0 < 1500, `took ${Date.now() - t0} ms`);
});

test('a set removed and logged again before the queue is sent does not bring the old note back', async () => {
  const sent = [];
  let online = false;
  const app = createDataLayer(
    { isOnline: () => online, upsert: async (table, rows) => { sent.push(...rows.map((r) => ({ table, ...r }))); return rows; }, remove: async () => {}, list: async () => [], activeProgram: async () => null, getSettings: async () => null, auth: { session: async () => null, onChange: () => () => {} } },
    { prefix: 'vf.renote.', listen: false },
  );
  const key = { program_id: 'p1', week_no: 1, workout_code: 'A', slot_code: 'A1', set_no: 1 };
  await app.sets.remove(key);
  await app.sets.upsert([{ ...key, weight_kg: 40, reps: 5 }]);
  online = true;
  await app.sync.flush();
  const row = sent.find((r) => r.table === 'set_logs');
  assert.equal(row.reps, 5);
  assert.equal(row.note, null);
});
