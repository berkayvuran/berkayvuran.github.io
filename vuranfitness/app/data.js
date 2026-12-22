// Data layer: Supabase client, auth, repositories, offline write queue and read caches (SPEC 3.4).
//
// Picking the layer (main.js):
//
//   const useMock = location.search.includes('mock=1') || localStorage.getItem('vf.mock') === '1';
//   const data = (await import(useMock ? './data-mock.js' : './data.js')).default;
//
// Both modules export the same names (auth, programs, workouts, sets, overrides, bodyWeights, settings, sync,
// loadSnapshot, refresh, isNetworkError) and a default object with the same members.
//
// Rows keep the database field names (snake_case). Keys for remove() are objects with the primary key fields.
//
// Writes: every write goes through one queue (localStorage['vf.queue']), coalesced by table + primary key.
// A write is tried at once; on a network failure (offline, fetch failure, 5xx, 408/429) or an auth failure
// (401, e.g. an expired token) it stays queued, the caller's promise resolves with the local row, and it is
// retried on `online`, on `visibilitychange` (visible), after the next successful write, every 20 s while the
// browser says it is online, and on sync.flush(). Any other error (4xx, RLS, constraint) rejects the caller's
// promise with the Supabase message and the item is dropped; if that happens in a background retry the error
// is passed to sync.onChange listeners.
//
// Order: programs, then workouts, then set_logs / weight_overrides / body_weights, then settings. set_logs has
// a composite FK to workouts, so sets.upsert() also queues an "ensure" of its workout row (insert, ignore when
// it exists) unless that workout is already known to exist.
//
// Reads: loadSnapshot(), programs.getActive() and settings.get() cache their last good result (vf.snapshot /
// vf.program / vf.settings) and return the cached copy (`fromCache: true` on snapshot and program) when the
// network fails. Every read overlays the writes still in the queue, so a set logged offline is visible after a
// reload.
//
// The caches also follow the writes: every write the server accepts (sent at once or flushed later from the
// queue) is folded into them with the overlay rules (upsert = merge by primary key or append, remove = delete by
// key). So after "log sets online, lose the network, relaunch" the cached snapshot still has those sets.
//   - vf.snapshot: only rows of the cached snapshot's programId are folded; a write for another program leaves
//     it untouched (no partial snapshot is ever built for a program that was never read). After startNewCycle
//     call refresh() (or loadSnapshot(newId)) online to cache the new program's snapshot. savedAt stays the time
//     of the last full read.
//   - vf.program: a program row saved with status 'active' becomes the cached active program; when the cached
//     program is saved completed/archived the cache becomes { program: null } until the next active row.
//   - vf.settings: the saved settings document replaces the cached one.
// Writes accepted while a read is in flight are replayed onto that read's result before it is cached (the
// response may predate them).
//
// refresh(programId) → Promise<{ program, snapshot, settings, fromCache }>
//   Flushes the queue, then re-reads the active program, the snapshot of program.id (or of programId when there
//   is no active program) and the settings. program = programs.getActive() shape or null, snapshot =
//   loadSnapshot() shape or null, settings = settings document or null. When offline, when writes are still
//   pending after the flush, or on a network error it returns the cached data (overlaid with the queue) and
//   fromCache: true; a part with nothing cached is null. It never rejects with a network error (other errors,
//   e.g. 401 signed out, still reject). Call it on visibilitychange / online.

const SUPABASE_URL = 'https://vwubvpjidodewzvtqjtf.supabase.co';
// Publishable key: public by design. Row level security protects the data; this key alone reads nothing.
const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_Pyhx-5-wLHw199bcT6URCA_O2Xu6QQY';

// supabase-js default storage key: sb-<project ref>-auth-token
const AUTH_STORAGE_KEY = `sb-${new URL(SUPABASE_URL).hostname.split('.')[0]}-auth-token`;
const RETRY_MS = 20000;
const MAX_BATCH = 200;
// A gym basement: connected but not answering. At start-up the cached copy is shown after this long.
const START_WAIT_MS = 3000;
const SESSION_WAIT_MS = 2000;
const READ_WAIT_MS = 20000; // a background read, or a start-up read with nothing cached
const FETCH_WAIT_MS = 20000; // any single request: a hanging write goes back to the queue instead of blocking it
const INVALID_LOGIN = 'E-posta veya şifre hatalı';

// ── Table metadata ─────────────────────────────────────────────────────────────────────────────────────────────

/** Columns the client may send per table (user_id, created_at, updated_at are server-side). */
const TABLES = {
  programs: {
    pk: ['id'],
    cols: ['id', 'name', 'cycle_no', 'status', 'config'],
    rank: 0,
    batch: 1, // one statement per row: the "one active program" index needs the old row completed first
    defaults: () => ({ name: 'Program', cycle_no: 1, status: 'active' }),
  },
  workouts: {
    pk: ['program_id', 'week_no', 'workout_code'],
    cols: ['program_id', 'week_no', 'workout_code', 'started_at', 'finished_at', 'skipped', 'notes'],
    rank: 1,
    order: ['week_no', 'workout_code'],
    defaults: () => ({ started_at: null, finished_at: null, skipped: false, notes: null }),
  },
  set_logs: {
    pk: ['program_id', 'week_no', 'workout_code', 'slot_code', 'set_no'],
    cols: ['program_id', 'week_no', 'workout_code', 'slot_code', 'set_no', 'weight_kg', 'reps', 'note', 'logged_at'],
    rank: 2,
    order: ['week_no', 'workout_code', 'slot_code', 'set_no'],
    defaults: () => ({ weight_kg: null, note: null, logged_at: new Date().toISOString() }),
  },
  weight_overrides: {
    pk: ['program_id', 'week_no', 'slot_code'],
    cols: ['program_id', 'week_no', 'slot_code', 'weight_kg'],
    rank: 2,
    order: ['week_no', 'slot_code'],
    defaults: () => ({}),
  },
  body_weights: {
    pk: ['program_id', 'week_no'],
    cols: ['program_id', 'week_no', 'weight_kg', 'measured_on'],
    rank: 2,
    order: ['week_no'],
    defaults: () => ({ measured_on: localDate() }),
  },
  settings: {
    pk: [], // one row per user; the server fills user_id
    cols: ['data'],
    rank: 3,
    conflict: 'user_id',
    defaults: () => ({ data: {} }),
  },
};

// ── Errors ─────────────────────────────────────────────────────────────────────────────────────────────────────

/** Error raised by the data layer. `status` is the HTTP status (0 = no response), `code` the Postgres/PostgREST code. */
export class DataError extends Error {
  /**
   * @param {string} message
   * @param {{status?: number, code?: string, details?: string, hint?: string, network?: boolean, table?: string}} [info]
   */
  constructor(message, info = {}) {
    super(message || 'Bilinmeyen veri hatası');
    this.name = 'DataError';
    this.status = info.status ?? null;
    this.code = info.code ?? null;
    this.details = info.details ?? null;
    this.hint = info.hint ?? null;
    this.table = info.table ?? null;
    this.network = info.network ?? isNetworkError({ message, status: info.status, name: info.name });
  }
}

const NETWORK_RE =
  /failed to fetch|fetch failed|load failed|networkerror|network request failed|network error|internet connection appears to be offline|err_internet_disconnected|err_network|retryablefetcherror|timed? ?out/i;

/**
 * True when an error means "could not reach the server" (worth retrying later): offline browser, fetch
 * TypeError ("Failed to fetch" in Chromium, "Load failed" in WebKit), PostgREST status 0, or a 5xx.
 * Accepts Error objects and Supabase `{ message, status }` error objects.
 * @param {unknown} err
 * @returns {boolean}
 */
export function isNetworkError(err) {
  if (!err) return false;
  const e = /** @type {any} */ (err);
  if (e.network === true) return true;
  if (typeof navigator !== 'undefined' && navigator && navigator.onLine === false) return true;
  if (typeof e.status === 'number' && (e.status === 0 || e.status >= 500)) return true;
  if (typeof e.name === 'string' && /RetryableFetchError|FetchError/.test(e.name)) return true;
  return NETWORK_RE.test(String(e.message || ''));
}

/** Network errors plus statuses worth retrying without dropping the write (timeouts, rate limit, auth expiry). */
function isRetryable(err) {
  if (isNetworkError(err)) return true;
  const s = /** @type {any} */ (err)?.status;
  const code = /** @type {any} */ (err)?.code;
  return s === 401 || s === 408 || s === 429 || code === 'PGRST301' || code === 'PGRST303';
}

function toDataError(error, status, table) {
  if (error instanceof DataError) return error;
  const st = typeof status === 'number' ? status : typeof error?.status === 'number' ? error.status : null;
  const msg = String(error?.message || error || 'Bilinmeyen veri hatası');
  return new DataError(msg, {
    status: st,
    code: error?.code || null,
    details: error?.details || null,
    hint: error?.hint || null,
    name: error?.name,
    table,
  });
}

// ── Small helpers ──────────────────────────────────────────────────────────────────────────────────────────────

function localDate(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function uuid() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  const b = new Uint8Array(16);
  if (globalThis.crypto?.getRandomValues) globalThis.crypto.getRandomValues(b);
  else for (let i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

function clone(v) {
  return v == null ? v : JSON.parse(JSON.stringify(v));
}

function storage(kind = 'localStorage') {
  try {
    return globalThis[kind] ?? null;
  } catch {
    return null; // access can throw in locked-down contexts
  }
}

/** Read JSON from storage; any failure (missing, corrupt, blocked) returns the fallback. */
export function readJSON(key, fallback = null, kind = 'localStorage') {
  try {
    const s = storage(kind)?.getItem(key);
    return s == null ? fallback : JSON.parse(s);
  } catch {
    return fallback;
  }
}

/**
 * Write JSON to storage. Returns false (and logs) on quota or access errors; never throws.
 * On failure the key is removed (no stale copy) unless keepOnFail is set.
 */
export function writeJSON(key, value, kind = 'localStorage', keepOnFail = false) {
  const st = storage(kind);
  if (!st) return false;
  try {
    if (value === undefined) st.removeItem(key);
    else st.setItem(key, JSON.stringify(value));
    return true;
  } catch (e) {
    console.warn(`[data] ${kind}['${key}'] yazılamadı:`, e?.message || e);
    if (keepOnFail) return false;
    try {
      st.removeItem(key); // never leave a stale copy behind a failed write
    } catch {
      /* ignore */
    }
    return false;
  }
}

function pick(table, row) {
  const out = {};
  for (const c of TABLES[table].cols) if (row && row[c] !== undefined) out[c] = row[c];
  return out;
}

function pkOf(table, row) {
  const out = {};
  for (const c of TABLES[table].pk) out[c] = row[c];
  return out;
}

function requirePk(table, row, what = 'satır') {
  if (!row || typeof row !== 'object') throw new DataError(`${table}: ${what} bir nesne olmalı`, { table, status: 400 });
  for (const c of TABLES[table].pk) {
    if (row[c] === undefined || row[c] === null || row[c] === '') {
      throw new DataError(`${table}: ${what} için '${c}' alanı eksik`, { table, status: 400 });
    }
  }
}

function keyOf(table, row) {
  const pk = TABLES[table].pk;
  return pk.length ? `${table}|${pk.map((c) => String(row[c])).join('|')}` : table;
}

function sortRows(table, rows) {
  const order = TABLES[table].order;
  if (!order) return rows;
  return rows.sort((a, b) => {
    for (const c of order) {
      if (a[c] < b[c]) return -1;
      if (a[c] > b[c]) return 1;
    }
    return 0;
  });
}

// ── Factory ────────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * Build a data layer over a backend adapter. data.js uses the Supabase adapter; data-mock.js an in-memory one,
 * so both share the queue, coalescing, caching and overlay logic.
 *
 * Adapter contract (all async, errors thrown as DataError or Supabase-shaped errors):
 *   isOnline(): boolean
 *   upsert(table, rows, { onConflict, ignoreDuplicates }) → rows written (server shape)
 *   remove(table, pk) → void
 *   list(table, programId, orderCols) → rows
 *   activeProgram() → program row | null
 *   getSettings() → settings row | null
 *   auth: { signIn(email, password) → session, signOut(), session() → session|null, onChange(cb) → unsubscribe }
 *
 * @param {object} adapter
 * @param {{ prefix?: string, listen?: boolean }} [options]
 */
export function createDataLayer(adapter, options = {}) {
  const prefix = options.prefix ?? 'vf.';
  const listen = options.listen ?? true;
  const K = {
    queue: `${prefix}queue`,
    snapshot: `${prefix}snapshot`,
    program: `${prefix}program`,
    settings: `${prefix}settings`,
  };

  /** @type {Array<{uid:string, key:string, table:string, op:'upsert'|'ensure'|'remove', row:object, at:string}>} */
  let queue = null;
  /** uid → waiters of the caller promises */
  const waiters = new Map();
  const listeners = new Set();
  const knownWorkouts = new Set();
  let flushing = null;
  let syncing = false;
  let again = false;
  let blocked = false; // last attempt failed with a retryable error
  let authBlocked = false; // last attempt failed with 401 (already reported once)
  let lastError = null;
  let retryTimer = null;
  let started = false;
  let seq = 0;

  // ── queue storage ──
  function q() {
    if (queue === null) {
      const stored = readJSON(K.queue, []);
      queue = Array.isArray(stored) ? stored.filter((it) => it && TABLES[it.table] && it.key && it.op) : [];
    }
    return queue;
  }

  function persist() {
    // keepOnFail: a quota error must not erase the older stored queue; the in-memory queue stays complete.
    if (!writeJSON(K.queue, q(), 'localStorage', true)) {
      emit(
        new DataError('Bekleyen kayıtlar cihaza yazılamadı (depolama dolu olabilir). Sayfayı kapatma.', {
          status: 507,
          network: false,
        }),
      );
    }
  }

  // ── status ──
  function status() {
    if (syncing && q().length) return 'syncing';
    if (!adapter.isOnline() || blocked) return 'offline';
    return 'online';
  }

  function emit(error = null) {
    if (error) lastError = error;
    const info = { status: status(), pending: q().length, error };
    for (const fn of [...listeners]) {
      try {
        fn(info);
      } catch (e) {
        console.error('[data] sync listener failed:', e);
      }
    }
  }

  // ── lifecycle ──
  function start() {
    if (started) return;
    started = true;
    q();
    if (listen && typeof window !== 'undefined' && window.addEventListener) {
      window.addEventListener('online', () => {
        blocked = false;
        flush();
      });
      window.addEventListener('offline', () => emit());
      if (typeof document !== 'undefined' && document.addEventListener) {
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') flush();
        });
      }
    }
    if (q().length) setTimeout(() => flush(), 0);
  }

  function scheduleRetry() {
    if (retryTimer || !adapter.isOnline()) return;
    retryTimer = setTimeout(() => {
      retryTimer = null;
      flush();
    }, RETRY_MS);
    retryTimer?.unref?.();
  }

  // ── waiters ──
  function addWaiter(uid, value) {
    return new Promise((resolve, reject) => {
      const list = waiters.get(uid) || [];
      list.push({ resolve, reject, value });
      waiters.set(uid, list);
    });
  }

  function settle(uid, ok, payload) {
    const list = waiters.get(uid);
    if (!list) return;
    waiters.delete(uid);
    for (const w of list) {
      if (ok) w.resolve(payload === undefined ? w.value : payload);
      else w.reject(payload);
    }
  }

  function moveWaiters(fromUid, toUid) {
    const list = waiters.get(fromUid);
    if (!list) return;
    waiters.delete(fromUid);
    waiters.set(toUid, [...(waiters.get(toUid) || []), ...list]);
  }

  /** Resolve every waiting caller with its local value: the write is safe in the queue. */
  function releaseQueued() {
    for (const it of q()) settle(it.uid, true, it.op === 'remove' ? undefined : clone(it.row));
  }

  // ── enqueue with coalescing ──
  function put(table, op, row) {
    const items = q();
    const key = keyOf(table, row);
    const uid = `${Date.now().toString(36)}-${(seq++).toString(36)}`;
    const at = new Date().toISOString();
    const idx = items.findIndex((it) => it.key === key);
    const prev = idx >= 0 ? items[idx] : null;

    if (op === 'ensure') {
      if (prev && prev.op !== 'remove') return null; // a pending upsert/ensure already creates the row
      const item = { uid, key, table, op, row: pick(table, row), at };
      if (prev) items[idx] = item;
      else items.push(item);
      persist();
      return item;
    }

    let item;
    if (op === 'upsert') {
      // After a remove that never left the device the server row may still exist: send every column, or the old note
      // (or any column this row leaves out) would live on.
      const merged = prev && prev.op === 'upsert' ? { ...prev.row, ...row } : prev ? { ...TABLES[table].defaults(), ...row } : row;
      item = { uid, key, table, op, row: merged, at };
      if (prev) moveWaiters(prev.uid, uid);
    } else {
      item = { uid, key, table, op, row: pkOf(table, row), at };
      if (prev) settle(prev.uid, true); // the pending upsert is superseded by the remove
    }
    if (prev) items[idx] = item; // in place: keeps the dependency order of the first write
    else items.push(item);
    persist();
    return item;
  }

  function enqueue(table, op, row) {
    start();
    const item = put(table, op, row);
    const p = addWaiter(item.uid, op === 'remove' ? clone(item.row) : clone(item.row));
    emit();
    if (!adapter.isOnline()) {
      releaseQueued();
    } else {
      flush();
    }
    return p;
  }

  // ── flush ──
  function nextBatch() {
    const items = q();
    if (!items.length) return null;
    const ordered = items
      .map((it, i) => ({ it, i }))
      .sort((a, b) => TABLES[a.it.table].rank - TABLES[b.it.table].rank || a.i - b.i)
      .map((x) => x.it);
    const head = ordered[0];
    if (head.op === 'remove') return [head];
    const sig = (it) => Object.keys(it.row).sort().join(',');
    const headSig = sig(head);
    const limit = TABLES[head.table].batch ?? MAX_BATCH;
    return ordered
      .filter((it) => it.table === head.table && it.op === head.op && sig(it) === headSig)
      .slice(0, limit);
  }

  async function execute(batch) {
    const { table, op } = batch[0];
    const meta = TABLES[table];
    if (op === 'remove') {
      await adapter.remove(table, batch[0].row);
      return [];
    }
    const onConflict = meta.conflict ?? meta.pk.join(',');
    return adapter.upsert(
      table,
      batch.map((it) => it.row),
      { onConflict, ignoreDuplicates: op === 'ensure' },
    );
  }

  function drop(uids) {
    const items = q();
    const before = items.length;
    queue = items.filter((it) => !uids.has(it.uid));
    if (queue.length !== before) persist();
  }

  function remember(table, row) {
    if (table === 'workouts' && row) knownWorkouts.add(keyOf('workouts', row));
  }

  /** @returns {Promise<'ok'|'stop'>} */
  async function processBatch(batch, errors) {
    let result;
    try {
      result = await execute(batch);
    } catch (raw) {
      const err = toDataError(raw, raw?.status, batch[0].table);
      if (isRetryable(err)) {
        blocked = true;
        if (err.status === 401) {
          // signed out or token expired: kept queued until the next sign-in; reported once
          if (!authBlocked) emit(err);
          authBlocked = true;
        } else lastError = null;
        return 'stop';
      }
      if (batch.length > 1) {
        for (const it of batch) {
          if ((await processBatch([it], errors)) === 'stop') return 'stop';
        }
        return 'ok';
      }
      const it = batch[0];
      drop(new Set([it.uid]));
      errors.push(err);
      const hadCaller = waiters.has(it.uid);
      settle(it.uid, false, err);
      if (!hadCaller) console.error('[data] kayıt reddedildi ve kuyruktan çıkarıldı:', err.message, it);
      emit(err);
      return 'ok';
    }
    blocked = false;
    authBlocked = false;
    lastError = null;
    if (retryTimer) {
      clearTimeout(retryTimer);
      retryTimer = null;
    }
    const rows = Array.isArray(result) ? result : [];
    const byKey = new Map(rows.map((r) => [keyOf(batch[0].table, r), r]));
    drop(new Set(batch.map((it) => it.uid)));
    foldIntoCaches(
      batch.map((it) => {
        const server = it.op === 'remove' ? null : byKey.get(it.key);
        return { table: it.table, op: it.op, row: server ? { ...it.row, ...server } : it.row };
      }),
    );
    for (const it of batch) {
      if (it.op !== 'remove') remember(it.table, it.row);
      const server = byKey.get(it.key);
      settle(it.uid, true, it.op === 'remove' ? undefined : clone(server ? server : it.row));
    }
    emit();
    return 'ok';
  }

  async function runPass(errors) {
    for (;;) {
      if (!adapter.isOnline()) {
        blocked = true;
        return 'stop';
      }
      const batch = nextBatch();
      if (!batch) return 'ok';
      if ((await processBatch(batch, errors)) === 'stop') return 'stop';
    }
  }

  /**
   * Push queued writes now. Resolves with { pending, errors } (errors = writes the server rejected and that
   * were dropped). Concurrent calls share one run.
   */
  function flush() {
    start();
    if (flushing) {
      again = true;
      return flushing;
    }
    syncing = true;
    emit();
    flushing = (async () => {
      const errors = [];
      let outcome = 'ok';
      try {
        do {
          again = false;
          outcome = await runPass(errors);
        } while (again && outcome === 'ok');
      } finally {
        flushing = null;
        syncing = false;
      }
      if (outcome === 'stop') {
        releaseQueued();
        scheduleRetry();
      }
      emit();
      return { pending: q().length, errors };
    })();
    return flushing;
  }

  // ── overlay of pending writes onto reads ──
  function overlay(table, rows, programId) {
    const items = q().filter((it) => it.table === table && (programId == null || it.row.program_id === programId));
    if (!items.length) return sortRows(table, rows);
    const map = new Map(rows.map((r) => [keyOf(table, r), r]));
    for (const it of items) {
      const cur = map.get(it.key);
      if (it.op === 'remove') map.delete(it.key);
      else if (it.op === 'ensure') {
        if (!cur) map.set(it.key, { ...TABLES[table].defaults(), ...it.row });
      } else map.set(it.key, { ...(cur || TABLES[table].defaults()), ...it.row });
    }
    return sortRows(table, [...map.values()]);
  }

  // ── read caches follow accepted writes ──
  const SNAP_FIELD = { workouts: 'workouts', set_logs: 'sets', weight_overrides: 'overrides', body_weights: 'bodyWeights' };

  /** Apply one accepted write ({ table, op, row }) to rows with the overlay rules. */
  function foldRows(table, rows, w) {
    const k = keyOf(table, w.row);
    const i = rows.findIndex((r) => keyOf(table, r) === k);
    if (w.op === 'remove') {
      if (i >= 0) rows.splice(i, 1);
    } else if (w.op === 'ensure') {
      if (i < 0) rows.push({ ...TABLES[table].defaults(), ...w.row });
    } else if (i >= 0) rows[i] = { ...rows[i], ...w.row };
    else rows.push({ ...TABLES[table].defaults(), ...w.row });
    return sortRows(table, rows);
  }

  /** Snapshot cache: only rows of the cached snapshot's program are folded. @returns {{value, changed}} */
  function foldSnapshot(snap, w) {
    const field = SNAP_FIELD[w.table];
    if (!snap || snap.programId !== w.row.program_id) return { value: snap, changed: false };
    snap[field] = foldRows(w.table, Array.isArray(snap[field]) ? snap[field] : [], w);
    return { value: snap, changed: true };
  }

  /** Program cache: an active row becomes the cached program; completing the cached one clears it. */
  function foldProgram(prog, w) {
    const cur = prog?.program && prog.program.id === w.row.id ? prog.program : null;
    const savedAt = prog?.savedAt ?? new Date().toISOString();
    if (w.op === 'remove') return cur ? { value: { program: null, savedAt }, changed: true } : { value: prog, changed: false };
    const merged = { ...(cur || TABLES.programs.defaults()), ...w.row };
    if (merged.status === 'active') return { value: { program: merged, savedAt }, changed: true };
    if (cur) return { value: { program: null, savedAt }, changed: true }; // the cached program was completed / archived
    return { value: prog, changed: false };
  }

  /** Settings cache: the saved document replaces the cached one. */
  function foldSettings(cached, w) {
    if (w.op === 'remove') return { value: cached, changed: false };
    return { value: { data: clone(w.row.data ?? {}), savedAt: cached?.savedAt ?? new Date().toISOString() }, changed: true };
  }

  const CACHES = {
    snapshot: { key: K.snapshot, fold: foldSnapshot, applies: (w) => !!SNAP_FIELD[w.table] },
    program: { key: K.program, fold: foldProgram, applies: (w) => w.table === 'programs' },
    settings: { key: K.settings, fold: foldSettings, applies: (w) => w.table === 'settings' },
  };

  /** Writes accepted while a read is in flight, replayed onto that read's result. */
  const readLogs = new Set();

  function foldValue(cache, value, writes) {
    let v = value;
    let changed = false;
    for (const w of writes) {
      if (!cache.applies(w)) continue;
      const r = cache.fold(v, w);
      if (r.changed) {
        v = r.value;
        changed = true;
      }
    }
    return { value: v, changed };
  }

  /** Fold accepted writes ({ table, op, row }) into vf.snapshot / vf.program / vf.settings. Never throws. */
  function foldIntoCaches(writes) {
    for (const log of readLogs) log.push(...writes);
    try {
      for (const cache of Object.values(CACHES)) {
        if (!writes.some(cache.applies)) continue;
        const r = foldValue(cache, readJSON(cache.key, null), writes);
        if (r.changed) writeJSON(cache.key, r.value);
      }
    } catch (e) {
      console.warn('[data] okuma önbelleği güncellenemedi:', e?.message || e);
    }
  }

  let slowUntil = 0; // a read just timed out: the next start-up reads do not wait their full time again

  /** The promise, or a network error after `ms`. */
  function within(ms, promise) {
    let timer = null;
    const late = new Promise((_, reject) => {
      timer = setTimeout(() => {
        slowUntil = Date.now() + 15000;
        reject(new DataError('Bağlantı zaman aşımına uğradı', { status: 0, network: true }));
      }, ms);
    });
    return Promise.race([promise, late]).finally(() => clearTimeout(timer));
  }

  /** How long a read may take: short at start-up when there is a cached copy to show instead. */
  function waitFor(startUp, hasCopy) {
    if (!startUp || !hasCopy) return READ_WAIT_MS;
    return Date.now() < slowUntil ? 200 : options.startWaitMs ?? START_WAIT_MS;
  }

  /**
   * Run a server read whose result is cached under `cache`: writes accepted while it was in flight are replayed
   * onto the result (the response may predate them), then the result is stored. Returns the stored value.
   */
  async function cachedRead(cache, fetchValue, waitMs) {
    const log = [];
    readLogs.add(log);
    try {
      const fresh = await within(waitMs, fetchValue());
      const { value } = foldValue(cache, fresh, log);
      writeJSON(cache.key, value);
      return value;
    } finally {
      readLogs.delete(log);
    }
  }

  // ── reads ──
  async function guardedRead(fn) {
    start();
    if (!adapter.isOnline()) throw new DataError('Çevrimdışı: sunucuya ulaşılamıyor', { status: 0, network: true });
    try {
      return await fn();
    } catch (raw) {
      throw toDataError(raw, raw?.status);
    }
  }

  async function listRaw(table, programId) {
    if (!programId) throw new DataError(`${table}: programId gerekli`, { table, status: 400 });
    const rows = await guardedRead(() => adapter.list(table, programId, TABLES[table].order || []));
    if (table === 'workouts') for (const r of rows) remember('workouts', r);
    return rows;
  }

  function lister(table) {
    return async (programId) => overlay(table, clone(await listRaw(table, programId)), programId);
  }

  /**
   * Fetch everything of a program in parallel. On a network failure returns the last cached copy for the same
   * program with `fromCache: true`; with no usable cache the network error is thrown.
   * @param {string} programId
   * @returns {Promise<{workouts: object[], sets: object[], overrides: object[], bodyWeights: object[], fromCache: boolean, savedAt: string}>}
   */
  function loadSnapshot(programId) {
    return readSnapshot(programId, true);
  }

  async function readSnapshot(programId, startUp) {
    let snap;
    let fromCache = false;
    try {
      snap = await cachedRead(CACHES.snapshot, async () => {
        const [w, s, o, b] = await Promise.all([
          listRaw('workouts', programId),
          listRaw('set_logs', programId),
          listRaw('weight_overrides', programId),
          listRaw('body_weights', programId),
        ]);
        return { programId, savedAt: new Date().toISOString(), workouts: w, sets: s, overrides: o, bodyWeights: b };
      }, waitFor(startUp, readJSON(K.snapshot, null)?.programId === programId));
    } catch (err) {
      if (!isNetworkError(err)) throw err;
      snap = cachedSnapshot(programId);
      if (!snap) throw err;
      fromCache = true;
    }
    return presentSnapshot(snap, programId, fromCache);
  }

  /** The cached snapshot of programId (workouts remembered for the FK ensure), or null. */
  function cachedSnapshot(programId) {
    const cached = readJSON(K.snapshot, null);
    if (!cached || cached.programId !== programId) return null;
    for (const r of cached.workouts || []) remember('workouts', r);
    return cached;
  }

  function presentSnapshot(snap, programId, fromCache) {
    return {
      workouts: overlay('workouts', clone(snap.workouts || []), programId),
      sets: overlay('set_logs', clone(snap.sets || []), programId),
      overrides: overlay('weight_overrides', clone(snap.overrides || []), programId),
      bodyWeights: overlay('body_weights', clone(snap.bodyWeights || []), programId),
      fromCache,
      savedAt: snap.savedAt,
    };
  }

  /** getActive() plus whether the answer came from the cache (also when it is null). */
  async function readActive(startUp = false) {
    try {
      const stored = await cachedRead(CACHES.program, async () => ({
        program: await guardedRead(() => adapter.activeProgram()),
        savedAt: new Date().toISOString(),
      }), waitFor(startUp, !!readJSON(K.program, null)));
      return { program: overlayProgram(stored.program), fromCache: false };
    } catch (err) {
      if (!isNetworkError(err)) throw err;
      const cached = readJSON(K.program, null);
      if (!cached || !('program' in cached)) throw err;
      return { program: cachedProgram(), fromCache: true };
    }
  }

  /** The cached active program overlaid with the queue, flagged fromCache, or null. */
  function cachedProgram() {
    const cached = readJSON(K.program, null);
    const p = overlayProgram(cached && 'program' in cached ? cached.program : null);
    return p ? { ...p, fromCache: true } : null;
  }

  function overlayProgram(program) {
    const pending = q().filter((it) => it.table === 'programs' && it.op === 'upsert');
    let p = program ? { ...program } : null;
    if (p) {
      const own = pending.find((it) => it.row.id === p.id);
      if (own) Object.assign(p, own.row);
    }
    if (!p || p.status !== 'active') {
      const active = pending.filter((it) => it.row.status === 'active').pop();
      if (active) p = { ...TABLES.programs.defaults(), ...active.row };
      else if (p && p.status !== 'active') p = null;
    }
    return p;
  }

  // ── auth ──
  const auth = {
    /**
     * Sign in with e-mail and password. Rejects with "E-posta veya şifre hatalı" on bad credentials.
     * @param {string} email @param {string} password
     * @returns {Promise<object>} the session
     */
    async signIn(email, password) {
      start();
      const session = await adapter.auth.signIn(String(email || '').trim(), String(password || ''));
      blocked = false;
      flush();
      return session;
    },
    /** Sign out on this device. Pending writes stay queued; the read caches are cleared. */
    async signOut() {
      start();
      await adapter.auth.signOut();
      writeJSON(K.snapshot, undefined);
      writeJSON(K.program, undefined);
      writeJSON(K.settings, undefined);
    },
    /** @returns {Promise<object|null>} the current session (null when signed out) */
    async session() {
      start();
      const session = await adapter.auth.session();
      if (session?.offline) slowUntil = Date.now() + 15000; // no answer for the sign-in: do not wait for the reads too
      return session;
    },
    /**
     * Subscribe to sign-in / sign-out / token refresh. cb(session|null, event).
     * @param {(session: object|null, event: string) => void} cb
     * @returns {() => void} unsubscribe
     */
    onChange(cb) {
      start();
      return adapter.auth.onChange((session, event) => {
        if (session && (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED')) {
          blocked = false;
          if (q().length) flush();
        }
        cb(session, event);
      });
    },
  };

  // ── programs ──
  const programs = {
    /**
     * The active program or null. On a network failure returns the cached copy flagged `fromCache: true`.
     * @returns {Promise<object|null>}
     */
    async getActive() {
      return (await readActive(true)).program;
    },
    /**
     * Upsert { id, name, cycle_no, status, config } (an id is generated when missing). Resolves with the
     * saved row (the local row when queued offline).
     * @param {object} program
     * @returns {Promise<object>}
     */
    async save(program) {
      if (!program || typeof program !== 'object') throw new DataError('programs: program nesnesi gerekli', { status: 400 });
      const row = pick('programs', { ...program, id: program.id || uuid() });
      if (!row.config) throw new DataError('programs: config gerekli', { table: 'programs', status: 400 });
      return enqueue('programs', 'upsert', row);
    },
    /**
     * Complete `fromProgram` and insert the next cycle (cycle_no + 1). Its config is a copy of fromProgram.config
     * with config.slots = a copy of `slots` when given (e.g. engine.newCycleSlots()), otherwise the slots exactly
     * as they are (start weights, manual flags and tests kept).
     * Two statements in the safe order (old completed first: one active program per user).
     * @param {object} fromProgram
     * @param {object[]} [slots] the full slots array of the new cycle
     * @returns {Promise<object>} the new program
     */
    async startNewCycle(fromProgram, slots) {
      if (!fromProgram?.id || !fromProgram.config) {
        throw new DataError('startNewCycle: kaynak program (id, config) gerekli', { table: 'programs', status: 400 });
      }
      const config = clone(fromProgram.config);
      if (Array.isArray(slots)) config.slots = clone(slots);
      await programs.save({ ...fromProgram, status: 'completed' });
      return programs.save({
        id: uuid(),
        name: fromProgram.name || 'Program',
        cycle_no: (Number(fromProgram.cycle_no) || 1) + 1,
        status: 'active',
        config,
      });
    },
  };

  // ── per-program tables ──
  function rowWrites(table, required = []) {
    return {
      listForProgram: lister(table),
      /**
       * Idempotent upsert keyed by the primary key; only the fields present are written.
       * @param {object} row
       */
      async upsert(row) {
        requirePk(table, row);
        for (const c of required) {
          if (row[c] === undefined || row[c] === null || row[c] === '') {
            throw new DataError(`${table}: '${c}' alanı gerekli`, { table, status: 400 });
          }
        }
        return enqueue(table, 'upsert', pick(table, row));
      },
      /**
       * Delete by primary key ({ program_id, week_no, ... }).
       * @param {object} key
       */
      async remove(key) {
        requirePk(table, key, 'anahtar');
        await enqueue(table, 'remove', pkOf(table, key));
        return pkOf(table, key);
      },
    };
  }

  const workoutsRepo = (() => {
    const base = rowWrites('workouts');
    return {
      /** @param {string} programId @returns {Promise<object[]>} */
      listForProgram: base.listForProgram,
      /** Upsert a workout row (start = upsert with started_at). @param {object} row @returns {Promise<object>} */
      upsert: base.upsert,
    };
  })();

  const setsBase = rowWrites('set_logs', ['reps']);
  const setsRepo = {
    /** @param {string} programId @returns {Promise<object[]>} */
    listForProgram: setsBase.listForProgram,
    /**
     * Upsert one or more sets. Ensures each set's workout row exists first (composite FK).
     * logged_at is stamped now when absent, so a set saved offline keeps its real time.
     * @param {object|object[]} rows
     * @returns {Promise<object[]>}
     */
    async upsert(rows) {
      const list = Array.isArray(rows) ? rows : [rows];
      const now = new Date().toISOString();
      const prepared = list.map((r) => {
        requirePk('set_logs', r);
        if (r.reps === undefined || r.reps === null || r.reps === '') {
          throw new DataError("set_logs: 'reps' alanı gerekli", { table: 'set_logs', status: 400 });
        }
        return pick('set_logs', { logged_at: now, ...r });
      });
      start();
      for (const r of prepared) {
        const wk = keyOf('workouts', r);
        if (!knownWorkouts.has(wk)) put('workouts', 'ensure', r);
      }
      return Promise.all(prepared.map((r) => enqueue('set_logs', 'upsert', r)));
    },
    /** Delete a set by { program_id, week_no, workout_code, slot_code, set_no }. */
    remove: setsBase.remove,
  };

  const bwBase = rowWrites('body_weights', ['weight_kg']);
  const bodyWeightsRepo = {
    listForProgram: bwBase.listForProgram,
    /** Upsert { program_id, week_no, weight_kg, measured_on? } (measured_on defaults to today, local). */
    upsert(row) {
      return bwBase.upsert(row && row.measured_on == null ? { ...row, measured_on: localDate() } : row);
    },
    remove: bwBase.remove,
  };

  const settingsRepo = {
    /**
     * The settings document ({} when none). Falls back to the cached copy on a network failure.
     * @returns {Promise<object>}
     */
    async get() {
      return (await readSettings(true)).data;
    },
    /**
     * Replace the settings document.
     * @param {object} data
     * @returns {Promise<object>}
     */
    async save(data) {
      if (!data || typeof data !== 'object') throw new DataError('settings: data nesnesi gerekli', { status: 400 });
      const row = await enqueue('settings', 'upsert', { data: clone(data) });
      return row?.data ?? data;
    },
  };

  /** settings.get() plus whether the answer came from the cache. */
  async function readSettings(startUp = false) {
    try {
      const stored = await cachedRead(CACHES.settings, async () => {
        const row = await guardedRead(() => adapter.getSettings());
        return { data: row?.data ?? {}, savedAt: new Date().toISOString() };
      }, waitFor(startUp, !!readJSON(K.settings, null)));
      return { data: overlaySettings(stored.data ?? {}), fromCache: false };
    } catch (err) {
      if (!isNetworkError(err)) throw err;
      const cached = readJSON(K.settings, null);
      if (!cached) throw err;
      return { data: overlaySettings(cached.data ?? {}), fromCache: true };
    }
  }

  function overlaySettings(data) {
    const pending = q().find((it) => it.table === 'settings' && it.op === 'upsert');
    return clone(pending ? pending.row.data : data);
  }

  /** The cached settings document overlaid with the queue, or null when nothing is cached or pending. */
  function cachedSettings() {
    const cached = readJSON(K.settings, null);
    if (!cached && !q().some((it) => it.table === 'settings' && it.op === 'upsert')) return null;
    return overlaySettings(cached?.data ?? {});
  }

  /**
   * Re-read program, snapshot and settings from the server (see the header for the full contract).
   * @param {string} [programId] snapshot to read when there is no active program
   * @returns {Promise<{program: object|null, snapshot: object|null, settings: object|null, fromCache: boolean}>}
   */
  async function refresh(programId) {
    start();
    if (adapter.isOnline() && q().length) await flush();
    const live = adapter.isOnline() && q().length === 0;
    let fromCache = !live;
    const read = async (fn, fallback) => {
      if (!live) return fallback();
      try {
        return await fn();
      } catch (err) {
        if (!isNetworkError(err)) throw err;
        fromCache = true;
        return fallback();
      }
    };
    const [program, settings] = await Promise.all([
      read(async () => {
        const r = await readActive();
        if (r.fromCache) fromCache = true;
        return r.program;
      }, cachedProgram),
      read(async () => {
        const r = await readSettings();
        if (r.fromCache) fromCache = true;
        return r.data;
      }, cachedSettings),
    ]);
    if (program?.fromCache) fromCache = true;
    const pid = program?.id ?? programId ?? null;
    const snapshot = pid
      ? await read(
          () => readSnapshot(pid, false),
          () => {
            const snap = cachedSnapshot(pid);
            return snap ? presentSnapshot(snap, pid, true) : null;
          },
        )
      : null;
    if (snapshot?.fromCache) fromCache = true;
    return { program, snapshot, settings, fromCache };
  }

  const sync = {
    /** @returns {'online'|'offline'|'syncing'} */
    status,
    /** @returns {number} queued writes */
    pending: () => q().length,
    /** Last error from a write that could not be delivered (rejected or blocked by auth), or null. */
    lastError: () => lastError,
    /**
     * Subscribe to queue/status changes. cb({ status, pending, error }); error is set when a background write
     * was rejected by the server (it has been dropped) or could not be stored.
     * @param {(info: {status: string, pending: number, error: Error|null}) => void} cb
     * @returns {() => void} unsubscribe
     */
    onChange(cb) {
      start();
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    /** Retry the queue now. @returns {Promise<{pending: number, errors: Error[]}>} */
    flush,
  };

  return {
    auth,
    programs,
    workouts: workoutsRepo,
    sets: setsRepo,
    overrides: rowWrites('weight_overrides', ['weight_kg']),
    bodyWeights: bodyWeightsRepo,
    settings: settingsRepo,
    sync,
    loadSnapshot,
    refresh,
    /** Internal hooks for the mock / tests. */
    __internal: {
      reload() {
        queue = null;
        knownWorkouts.clear();
        blocked = false;
        authBlocked = false;
        lastError = null;
        for (const uid of [...waiters.keys()]) settle(uid, true);
        q();
        emit();
      },
      queue: () => clone(q()),
      emit: () => emit(),
      keys: K,
    },
  };
}

// ── Supabase adapter ───────────────────────────────────────────────────────────────────────────────────────────

let client = null;

function getClient() {
  if (client) return client;
  const sb = typeof window !== 'undefined' ? window.supabase : undefined;
  if (!sb || typeof sb.createClient !== 'function') {
    throw new Error('Supabase istemcisi yüklenmedi: vendor/supabase.js, app modülünden önce yüklenmeli (window.supabase yok).');
  }
  client = sb.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
    global: { fetch: fetchWithin },
  });
  return client;
}

/** fetch that gives up after FETCH_WAIT_MS (the browser itself may wait minutes on a dead connection). */
function fetchWithin(input, init = {}) {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(new DOMException('request timed out', 'TimeoutError')), FETCH_WAIT_MS);
  init.signal?.addEventListener('abort', () => abort.abort(init.signal.reason), { once: true });
  return fetch(input, { ...init, signal: abort.signal }).finally(() => clearTimeout(timer));
}

function check({ data, error, status }, table) {
  if (error) throw toDataError(error, status, table);
  return data;
}

const supabaseAdapter = {
  isOnline: () => !(typeof navigator !== 'undefined' && navigator && navigator.onLine === false),

  async upsert(table, rows, { onConflict, ignoreDuplicates }) {
    const res = await getClient()
      .from(table)
      .upsert(rows, { onConflict, ignoreDuplicates, defaultToNull: false })
      .select();
    return check(res, table) || [];
  },

  async remove(table, pk) {
    check(await getClient().from(table).delete().match(pk), table);
  },

  async list(table, programId, orderCols) {
    let query = getClient().from(table).select('*').eq('program_id', programId);
    for (const c of orderCols) query = query.order(c, { ascending: true });
    return check(await query.retry(false), table) || [];
  },

  async activeProgram() {
    const res = await getClient()
      .from('programs')
      .select('*')
      .eq('status', 'active')
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle()
      .retry(false);
    return check(res, 'programs') ?? null;
  },

  async getSettings() {
    const res = await getClient().from('settings').select('data, updated_at').maybeSingle().retry(false);
    return check(res, 'settings') ?? null;
  },

  auth: {
    async signIn(email, password) {
      const { data, error } = await getClient().auth.signInWithPassword({ email, password });
      if (error) {
        if (isNetworkError(error)) {
          throw new DataError('Sunucuya ulaşılamadı. Bağlantını kontrol et.', { status: 0, network: true });
        }
        if (error.code === 'invalid_credentials' || /invalid login credentials/i.test(error.message || '')) {
          throw new DataError(INVALID_LOGIN, { status: error.status ?? 400, code: error.code });
        }
        throw toDataError(error, error.status);
      }
      return data.session;
    },
    async signOut() {
      // local scope: signing out on the phone must not end the desktop session
      const { error } = await getClient().auth.signOut({ scope: 'local' });
      if (error) throw toDataError(error, error.status);
    },
    async session() {
      // Start-up with an expired access token and no usable network: supabase-js keeps retrying the refresh for half
      // a minute. The stored session (flagged offline) lets the app open from its caches at once; writes stay queued
      // and the token refreshes when the network is back.
      const stored = readJSON(AUTH_STORAGE_KEY, null);
      const usable = stored?.access_token && stored?.user ? { ...stored, offline: true } : null;
      const asked = getClient().auth.getSession();
      if (usable && !supabaseAdapter.isOnline()) return usable;
      const late = new Promise((resolve) => setTimeout(resolve, SESSION_WAIT_MS, null));
      const answer = await (usable ? Promise.race([asked, late]) : asked);
      if (!answer) return usable;
      const { data, error } = answer;
      if (error) {
        if (isNetworkError(error) && usable) return usable;
        throw toDataError(error, error.status);
      }
      return data.session ?? null;
    },
    onChange(cb) {
      const { data } = getClient().auth.onAuthStateChange((event, session) => {
        // Defer: calling Supabase inside this callback can deadlock the auth lock (supabase-js docs).
        setTimeout(() => cb(session ?? null, event), 0);
      });
      return () => data?.subscription?.unsubscribe();
    },
  },
};

// ── Public API ─────────────────────────────────────────────────────────────────────────────────────────────────

const layer = createDataLayer(supabaseAdapter, { prefix: 'vf.' });

/** Auth: signIn(email, password), signOut(), session(), onChange(cb). */
export const auth = layer.auth;
/** Programs: getActive(), save(program), startNewCycle(fromProgram, slots?). */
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
/** refresh(programId) → { program, snapshot, settings, fromCache }; never rejects with a network error. */
export const refresh = layer.refresh;

export default { auth, programs, workouts, sets, overrides, bodyWeights, settings, sync, loadSnapshot, refresh, isNetworkError };
