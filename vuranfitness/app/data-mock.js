// In-memory data layer with the same surface as data.js, for tests and `?mock=1`.
//
// The queue, coalescing, caching and overlay logic is the real one (createDataLayer from data.js); only the
// backend is replaced by a small in-memory "database" that mimics PostgREST: natural-key upserts that patch
// only the sent columns, the composite FK set_logs → workouts, the check constraints, one active program per
// user, and a 401 when nobody is signed in. Nothing here talks to the network.
//
// Storage (all separate from the real layer's keys, so a mock run never leaks into the real queue):
//   localStorage['vf.mock.db']        the mock database (survives a page reload in E2E tests)
//   localStorage['vf.mock.queue']     the offline queue
//   localStorage['vf.mock.snapshot' | 'vf.mock.program' | 'vf.mock.settings']   read caches
//   sessionStorage['vf.mock.session'] the signed-in session
//
// Sign in with any e-mail and the password "test".
// Tests drive scenarios through `__mock`: reset(), state(), setOffline(bool), seedHistory(partial), setLatency(ms).

import { createDataLayer, DataError, isNetworkError, readJSON, writeJSON } from './data.js';
import * as fixture from '../tests/fixtures/program.fixture.js';

const DB_KEY = 'vf.mock.db';
const SESSION_KEY = 'vf.mock.session';
const MOCK_USER_ID = '00000000-0000-4000-8000-00000000f17e';
const PASSWORD = 'test';
const PREFIX = 'vf.mock.';

let latency = 30;
let offline = false;
let db = null;
const authListeners = new Set();

// ── database ───────────────────────────────────────────────────────────────────────────────────────────────────

const PK = {
  programs: ['id'],
  workouts: ['program_id', 'week_no', 'workout_code'],
  set_logs: ['program_id', 'week_no', 'workout_code', 'slot_code', 'set_no'],
  weight_overrides: ['program_id', 'week_no', 'slot_code'],
  body_weights: ['program_id', 'week_no'],
  settings: ['user_id'],
};

const ORDER = {
  programs: ['created_at'],
  workouts: ['week_no', 'workout_code'],
  set_logs: ['week_no', 'workout_code', 'slot_code', 'set_no'],
  weight_overrides: ['week_no', 'slot_code'],
  body_weights: ['week_no'],
  settings: [],
};

function emptyDb() {
  return { programs: [], workouts: [], set_logs: [], weight_overrides: [], body_weights: [], settings: [] };
}

function clone(v) {
  return v == null ? v : JSON.parse(JSON.stringify(v));
}

function nowIso() {
  return new Date().toISOString();
}

function today() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function fixtureProgram() {
  return fixture && typeof fixture === 'object' && 'FIXTURE_PROGRAM' in fixture ? fixture.FIXTURE_PROGRAM : null;
}

function seed(program) {
  const fresh = emptyDb();
  if (program) {
    const t = nowIso();
    fresh.programs.push({
      name: 'Program',
      cycle_no: 1,
      status: 'active',
      ...clone(program),
      user_id: MOCK_USER_ID,
      created_at: t,
      updated_at: t,
    });
  }
  return fresh;
}

function getDb() {
  if (!db) {
    const stored = readJSON(DB_KEY, null);
    db = stored && typeof stored === 'object' && Array.isArray(stored.programs) ? { ...emptyDb(), ...stored } : seed(fixtureProgram());
    save();
  }
  return db;
}

function save() {
  writeJSON(DB_KEY, db);
}

function keyOf(table, row) {
  return PK[table].map((c) => String(row[c])).join('|');
}

function sortRows(table, rows) {
  const order = ORDER[table];
  return rows.sort((a, b) => {
    for (const c of order) {
      if (a[c] < b[c]) return -1;
      if (a[c] > b[c]) return 1;
    }
    return 0;
  });
}

function defaultsFor(table) {
  const t = nowIso();
  switch (table) {
    case 'programs':
      return { name: 'Program', cycle_no: 1, status: 'active', created_at: t, updated_at: t };
    case 'workouts':
      return { started_at: null, finished_at: null, skipped: false, notes: null };
    case 'set_logs':
      return { weight_kg: null, note: null, logged_at: t };
    case 'body_weights':
      return { measured_on: today() };
    case 'settings':
      return { data: {}, updated_at: t };
    default:
      return {};
  }
}

function pgError(message, status, code) {
  return new DataError(message, { status, code, network: false });
}

/** Constraint checks of schema.sql, applied to the row as it would be stored. */
function checkRow(table, row, store) {
  const notNull = (c) => {
    if (row[c] === null || row[c] === undefined) {
      throw pgError(`null value in column "${c}" of relation "${table}" violates not-null constraint`, 400, '23502');
    }
  };
  const checkFail = (name) => {
    throw pgError(`new row for relation "${table}" violates check constraint "${name}"`, 400, '23514');
  };
  for (const c of PK[table]) notNull(c);
  switch (table) {
    case 'programs': {
      notNull('config');
      if (!['active', 'completed', 'archived'].includes(row.status)) checkFail('programs_status_check');
      if (row.status === 'active') {
        const other = store.programs.find((p) => p.user_id === row.user_id && p.status === 'active' && p.id !== row.id);
        if (other) {
          throw pgError(
            'duplicate key value violates unique constraint "programs_one_active_per_user"',
            409,
            '23505',
          );
        }
      }
      break;
    }
    case 'workouts':
      if (!(Number.isInteger(row.week_no) && row.week_no >= 1 && row.week_no <= 99)) checkFail('workouts_week_no_check');
      if (!['A', 'B', 'C', 'R1', 'R2'].includes(row.workout_code)) checkFail('workouts_workout_code_check');
      if (!store.programs.some((p) => p.id === row.program_id)) {
        throw pgError('insert or update on table "workouts" violates foreign key constraint', 409, '23503');
      }
      break;
    case 'set_logs':
      notNull('reps');
      if (!(Number.isInteger(row.set_no) && row.set_no >= 1 && row.set_no <= 8)) checkFail('set_logs_set_no_check');
      if (!(Number.isInteger(row.reps) && row.reps >= 0)) checkFail('set_logs_reps_check');
      if (!store.workouts.some((w) => keyOf('workouts', w) === keyOf('workouts', row))) {
        throw pgError(
          'insert or update on table "set_logs" violates foreign key constraint "set_logs_program_id_week_no_workout_code_fkey"',
          409,
          '23503',
        );
      }
      break;
    case 'weight_overrides':
    case 'body_weights':
      notNull('weight_kg');
      if (!store.programs.some((p) => p.id === row.program_id)) {
        throw pgError(`insert or update on table "${table}" violates foreign key constraint`, 409, '23503');
      }
      break;
    default:
      break;
  }
}

/** PostgREST-like upsert on a copy of the db; commits only when every row passes. */
function applyUpsert(store, table, rows, { ignoreDuplicates = false } = {}, userId = MOCK_USER_ID) {
  const out = [];
  for (const input of rows) {
    const row = table === 'settings' ? { ...input, user_id: userId } : { ...input };
    const list = store[table];
    const idx = list.findIndex((r) => keyOf(table, r) === keyOf(table, row) && r.user_id === userId);
    if (idx >= 0) {
      if (ignoreDuplicates) continue;
      const next = { ...list[idx], ...row };
      if (table === 'programs' || table === 'settings') next.updated_at = nowIso();
      checkRow(table, next, store);
      list[idx] = next;
      out.push(clone(next));
    } else {
      const next = { ...defaultsFor(table), ...row, user_id: userId };
      checkRow(table, next, store);
      list.push(next);
      out.push(clone(next));
    }
  }
  return out;
}

function cascade(store) {
  const programIds = new Set(store.programs.map((p) => p.id));
  for (const t of ['workouts', 'weight_overrides', 'body_weights']) {
    store[t] = store[t].filter((r) => programIds.has(r.program_id));
  }
  const workoutKeys = new Set(store.workouts.map((w) => keyOf('workouts', w)));
  store.set_logs = store.set_logs.filter((s) => workoutKeys.has(keyOf('workouts', s)));
}

// ── adapter ────────────────────────────────────────────────────────────────────────────────────────────────────

function isOnline() {
  return !offline && !(typeof navigator !== 'undefined' && navigator && navigator.onLine === false);
}

function wait() {
  return new Promise((resolve) => setTimeout(resolve, latency));
}

function networkError() {
  return new DataError('TypeError: Failed to fetch', { status: 0, network: true });
}

function currentSession() {
  return readJSON(SESSION_KEY, null, 'sessionStorage');
}

function requireUser() {
  const s = currentSession();
  if (!s?.user?.id) throw pgError('JWT missing: oturum açılmamış', 401, 'PGRST301');
  return s.user.id;
}

async function roundTrip(fn) {
  await wait();
  if (!isOnline()) throw networkError();
  return fn();
}

function notifyAuth(session, event) {
  for (const cb of [...authListeners]) {
    setTimeout(() => cb(session, event), 0);
  }
}

const adapter = {
  isOnline,

  upsert(table, rows, opts) {
    return roundTrip(() => {
      const userId = requireUser();
      const draft = clone(getDb());
      const out = applyUpsert(draft, table, rows, opts, userId);
      db = draft;
      save();
      return out;
    });
  },

  remove(table, pk) {
    return roundTrip(() => {
      const userId = requireUser();
      const store = getDb();
      const k = keyOf(table, pk);
      store[table] = store[table].filter((r) => !(r.user_id === userId && keyOf(table, r) === k));
      cascade(store);
      save();
    });
  },

  list(table, programId) {
    return roundTrip(() => {
      const userId = requireUser();
      return sortRows(table, clone(getDb()[table].filter((r) => r.user_id === userId && r.program_id === programId)));
    });
  },

  activeProgram() {
    return roundTrip(() => {
      const userId = requireUser();
      const p = getDb().programs.filter((r) => r.user_id === userId && r.status === 'active').pop();
      return p ? clone(p) : null;
    });
  },

  getSettings() {
    return roundTrip(() => {
      const userId = requireUser();
      const s = getDb().settings.find((r) => r.user_id === userId);
      return s ? clone(s) : null;
    });
  },

  auth: {
    async signIn(email, password) {
      await wait();
      if (!isOnline()) throw new DataError('Sunucuya ulaşılamadı. Bağlantını kontrol et.', { status: 0, network: true });
      if (!email || !String(email).includes('@') || password !== PASSWORD) {
        throw new DataError('E-posta veya şifre hatalı', { status: 400, code: 'invalid_credentials', network: false });
      }
      const session = {
        access_token: 'mock-access-token',
        token_type: 'bearer',
        expires_at: Math.floor(Date.now() / 1000) + 3600,
        user: { id: MOCK_USER_ID, email: String(email) },
      };
      writeJSON(SESSION_KEY, session, 'sessionStorage');
      notifyAuth(clone(session), 'SIGNED_IN');
      return clone(session);
    },
    async signOut() {
      await wait();
      writeJSON(SESSION_KEY, undefined, 'sessionStorage');
      notifyAuth(null, 'SIGNED_OUT');
    },
    async session() {
      return clone(currentSession());
    },
    onChange(cb) {
      authListeners.add(cb);
      return () => authListeners.delete(cb);
    },
  },
};

// ── public API ─────────────────────────────────────────────────────────────────────────────────────────────────

const layer = createDataLayer(adapter, { prefix: PREFIX });

export { isNetworkError };
/** Auth: signIn(email, password) (password "test"), signOut(), session(), onChange(cb). */
export const auth = layer.auth;
/** Programs: getActive(), save(program), startNewCycle(fromProgram, startWeights). */
export const programs = layer.programs;
/** Workouts: listForProgram(programId), upsert(row). */
export const workouts = layer.workouts;
/** Set logs: listForProgram(programId), upsert(rows), remove(key). */
export const sets = layer.sets;
/** Weight overrides: listForProgram(programId), upsert(row), remove(key). */
export const overrides = layer.overrides;
/** Body weights: listForProgram(programId), upsert(row), remove(key). */
export const bodyWeights = layer.bodyWeights;
/** Settings: get(), save(data). */
export const settings = layer.settings;
/** Sync: status(), pending(), onChange(cb), flush(), lastError(). */
export const sync = layer.sync;
/** loadSnapshot(programId) → { workouts, sets, overrides, bodyWeights, fromCache, savedAt }. */
export const loadSnapshot = layer.loadSnapshot;
/** Same contract as data.js: re-reads program, snapshot and settings; never rejects with a network error. */
export const refresh = layer.refresh;

/** Test hooks. */
export const __mock = {
  /** The mock user's id (every row the mock writes carries it). */
  userId: MOCK_USER_ID,

  /**
   * Wipe the mock (db, queue, caches, session, offline flag) and seed it again.
   * @param {{ program?: object|null }} [opts]  program to seed instead of FIXTURE_PROGRAM (null = no program)
   */
  reset(opts = {}) {
    offline = false;
    for (const k of ['db', 'queue', 'snapshot', 'program', 'settings']) writeJSON(`${PREFIX}${k}`, undefined);
    writeJSON(SESSION_KEY, undefined, 'sessionStorage');
    db = seed('program' in opts ? opts.program : fixtureProgram());
    save();
    layer.__internal.reload();
  },

  /** Deep copy of { db, queue, offline, session, latency }. */
  state() {
    return {
      db: clone(getDb()),
      queue: layer.__internal.queue(),
      offline,
      session: clone(currentSession()),
      latency,
    };
  },

  /**
   * Simulate losing / regaining the network. Going back online flushes the queue (returns its promise).
   * @param {boolean} value
   */
  setOffline(value) {
    offline = !!value;
    if (offline) {
      layer.__internal.emit();
      return Promise.resolve({ pending: layer.sync.pending(), errors: [] });
    }
    return layer.sync.flush();
  },

  /** Artificial round-trip delay in ms (default 30). */
  setLatency(ms) {
    latency = Math.max(0, Number(ms) || 0);
  },

  /**
   * Insert history rows directly into the mock db (no latency, no queue). program_id defaults to the active
   * program; a set's workout row is created when missing.
   * @param {{ workouts?: object[], sets?: object[], overrides?: object[], bodyWeights?: object[], settings?: object }} partial
   */
  seedHistory(partial = {}) {
    const store = clone(getDb());
    const active = store.programs.find((p) => p.status === 'active');
    const withProgram = (r) => ({ program_id: active?.id, ...r });
    applyUpsert(store, 'workouts', (partial.workouts || []).map(withProgram));
    const sets = (partial.sets || []).map(withProgram);
    applyUpsert(
      store,
      'workouts',
      sets.map((s) => ({ program_id: s.program_id, week_no: s.week_no, workout_code: s.workout_code })),
      { ignoreDuplicates: true },
    );
    applyUpsert(store, 'set_logs', sets);
    applyUpsert(store, 'weight_overrides', (partial.overrides || []).map(withProgram));
    applyUpsert(store, 'body_weights', (partial.bodyWeights || []).map(withProgram));
    if (partial.settings) applyUpsert(store, 'settings', [{ data: partial.settings }]);
    db = store;
    save();
    return clone(db);
  },
};

export default { auth, programs, workouts, sets, overrides, bodyWeights, settings, sync, loadSnapshot, refresh, isNetworkError };
