/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export const APP_IDB_NAME = 'corridas_de_rua_app_db';
export const APP_IDB_VERSION = 1;

export const IDB_STORES = {
  RUN_PHOTOS: 'run_photos',
  ACTIVITY_STREAMS_CACHE: 'activity_streams_cache',
  RUNS_CACHE: 'runs_cache',
  SYNC_OUTBOX: 'sync_outbox',
  STATS_SNAPSHOTS: 'stats_snapshots',
  APP_KV: 'app_kv',
} as const;

export interface StoredRunPhotoRecord {
  id: string;
  runId: string;
  dataUrl: string;
  createdAt: number;
  name?: string;
}

export interface CachedActivityStreamRecord {
  runId: string;
  summaryPolyline?: string;
  latLng?: Array<[number, number]>;
  altitude?: number[];
  heartrate?: number[];
  pace?: number[];
  timeOffsets?: number[];
  updatedAt: string;
}

export interface CachedRunRecord {
  id: string;
  date: string;
  startTime?: string;
  distance: number;
  timeSeconds: number;
  paceSeconds: number;
  type: string;
  modality?: 'run' | 'trail';
  elevationGain?: number;
}

export type SyncOutboxAction =
  | 'sync_runs'
  | 'delete_run'
  | 'telemetry_ping'
  | 'save_streams'
  | 'save_biometrics'
  | 'save_zones'
  | 'save_prescribed';

export type SyncOutboxStatus = 'pending' | 'syncing' | 'failed';

export interface SyncOutboxItem {
  id: string;
  action: SyncOutboxAction;
  payload: unknown;
  status: SyncOutboxStatus;
  retryCount: number;
  lastError: string | null;
  createdAt: string;
}

export interface MonthlyStatsBucket {
  weekKm: number;
  monthKm: number;
  totalKm: number;
  avgPace: number;
  bestPace: number;
  maxDistance: number;
  totalRuns: number;
  monthRuns: number;
  totalElevation: number;
  monthElevation: number;
}

export interface MonthlyStatsSummarySnapshot {
  key: 'monthly_stats_summary';
  updatedAt: string;
  all: MonthlyStatsBucket;
  run: MonthlyStatsBucket;
  trail: MonthlyStatsBucket;
}

export interface AppKvRecord {
  key: string;
  value: unknown;
  updatedAt: number;
}

const LEGACY_HEAVY_STORAGE_KEYS = [
  'corridas_de_rua_runs_v1',
  'corridas_de_rua_plan_v1',
  'corridas_de_rua_archived_plans_v1',
  'corridas_de_rua_feed_posts_v1',
  'corridas_de_rua_feed_interactions_v1',
  'corridas_de_rua_shoes_v1',
  'corridas_de_rua_trail_plan_v1',
  'corridas_de_rua_pending_pings_v1',
  'corridas_de_rua_pending_deletes_v1',
] as const;

let dbPromise: Promise<IDBDatabase> | null = null;
let migrationPromise: Promise<void> | null = null;

export function isIndexedDbAvailable(): boolean {
  return typeof window !== 'undefined' && typeof window.indexedDB !== 'undefined';
}

export function openAppDb(): Promise<IDBDatabase> {
  if (!isIndexedDbAvailable()) {
    return Promise.reject(new Error('IndexedDB indisponível neste navegador.'));
  }
  if (dbPromise) return dbPromise;

  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    const req = window.indexedDB.open(APP_IDB_NAME, APP_IDB_VERSION);

    req.onupgradeneeded = () => {
      const db = req.result;

      if (!db.objectStoreNames.contains(IDB_STORES.RUN_PHOTOS)) {
        const photosStore = db.createObjectStore(IDB_STORES.RUN_PHOTOS, { keyPath: 'id' });
        photosStore.createIndex('runId', 'runId', { unique: false });
      }

      if (!db.objectStoreNames.contains(IDB_STORES.ACTIVITY_STREAMS_CACHE)) {
        db.createObjectStore(IDB_STORES.ACTIVITY_STREAMS_CACHE, { keyPath: 'runId' });
      }

      if (!db.objectStoreNames.contains(IDB_STORES.RUNS_CACHE)) {
        const runsStore = db.createObjectStore(IDB_STORES.RUNS_CACHE, { keyPath: 'id' });
        runsStore.createIndex('date', 'date', { unique: false });
      }

      if (!db.objectStoreNames.contains(IDB_STORES.SYNC_OUTBOX)) {
        const outboxStore = db.createObjectStore(IDB_STORES.SYNC_OUTBOX, { keyPath: 'id' });
        outboxStore.createIndex('status', 'status', { unique: false });
        outboxStore.createIndex('createdAt', 'createdAt', { unique: false });
      }

      if (!db.objectStoreNames.contains(IDB_STORES.STATS_SNAPSHOTS)) {
        db.createObjectStore(IDB_STORES.STATS_SNAPSHOTS, { keyPath: 'key' });
      }

      if (!db.objectStoreNames.contains(IDB_STORES.APP_KV)) {
        db.createObjectStore(IDB_STORES.APP_KV, { keyPath: 'key' });
      }
    };

    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      resolve(db);
    };

    req.onerror = () => {
      dbPromise = null;
      reject(req.error || new Error('Não foi possível abrir o IndexedDB.'));
    };
  });

  return dbPromise;
}

async function runTx<T>(
  storeName: string,
  mode: IDBTransactionMode,
  executor: (store: IDBObjectStore) => IDBRequest<T> | void
): Promise<T> {
  const db = await openAppDb();
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction(storeName, mode);
    const store = tx.objectStore(storeName);
    let result: T | undefined;
    try {
      const req = executor(store);
      if (req) {
        req.onsuccess = () => {
          result = req.result;
        };
        req.onerror = () => reject(req.error || new Error('Falha na operação do IndexedDB.'));
      }
    } catch (err) {
      reject(err);
      return;
    }
    tx.oncomplete = () => resolve(result as T);
    tx.onerror = () => reject(tx.error || new Error('Erro na transação do IndexedDB.'));
    tx.onabort = () => reject(tx.error || new Error('Transação do IndexedDB abortada.'));
  });
}

// ---------------- 1. RUN PHOTOS STORE ----------------

export async function idbGetAllPhotos(): Promise<StoredRunPhotoRecord[]> {
  if (!isIndexedDbAvailable()) return [];
  const rows = await runTx<StoredRunPhotoRecord[]>(IDB_STORES.RUN_PHOTOS, 'readonly', (s) =>
    s.getAll()
  );
  const list = Array.isArray(rows) ? rows : [];
  list.sort((a, b) => a.createdAt - b.createdAt);
  return list;
}

export async function idbPutPhotos(photos: StoredRunPhotoRecord[]): Promise<void> {
  if (!isIndexedDbAvailable() || photos.length === 0) return;
  await runTx<void>(IDB_STORES.RUN_PHOTOS, 'readwrite', (store) => {
    for (const p of photos) store.put(p);
  });
}

export async function idbDeletePhotosByIds(ids: string[]): Promise<void> {
  if (!isIndexedDbAvailable() || ids.length === 0) return;
  await runTx<void>(IDB_STORES.RUN_PHOTOS, 'readwrite', (store) => {
    for (const id of ids) store.delete(id);
  });
}

export async function idbDeletePhotosByRunId(runId: string): Promise<void> {
  if (!isIndexedDbAvailable()) return;
  const db = await openAppDb();
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction(IDB_STORES.RUN_PHOTOS, 'readwrite');
    const store = tx.objectStore(IDB_STORES.RUN_PHOTOS);
    const idx = store.index('runId');
    const req = idx.getAllKeys(runId);
    req.onsuccess = () => {
      for (const k of req.result || []) store.delete(k);
    };
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Erro ao excluir fotos da corrida.'));
  });
}

export async function idbReplaceAllPhotos(photos: StoredRunPhotoRecord[]): Promise<void> {
  if (!isIndexedDbAvailable()) return;
  await runTx<void>(IDB_STORES.RUN_PHOTOS, 'readwrite', (store) => {
    store.clear();
    for (const p of photos) store.put(p);
  });
}

export async function idbMergePhotos(photos: StoredRunPhotoRecord[]): Promise<void> {
  if (!isIndexedDbAvailable() || photos.length === 0) return;
  await runTx<void>(IDB_STORES.RUN_PHOTOS, 'readwrite', (store) => {
    for (const p of photos) {
      const check = store.getKey(p.id);
      check.onsuccess = () => {
        if (check.result === undefined) store.put(p);
      };
    }
  });
}

// ---------------- 2. ACTIVITY STREAMS CACHE STORE ----------------

export async function idbGetActivityStream(
  runId: string
): Promise<CachedActivityStreamRecord | null> {
  if (!isIndexedDbAvailable() || !runId) return null;
  const rec = await runTx<CachedActivityStreamRecord | undefined>(
    IDB_STORES.ACTIVITY_STREAMS_CACHE,
    'readonly',
    (s) => s.get(runId)
  );
  return rec ?? null;
}

export async function idbPutActivityStream(record: CachedActivityStreamRecord): Promise<void> {
  if (!isIndexedDbAvailable() || !record?.runId) return;
  await runTx<void>(IDB_STORES.ACTIVITY_STREAMS_CACHE, 'readwrite', (s) => {
    s.put({ ...record, updatedAt: record.updatedAt || new Date().toISOString() });
  });
}

// ---------------- 3. RUNS CACHE STORE ----------------

export async function idbGetAllCachedRuns<T extends CachedRunRecord = CachedRunRecord>(): Promise<
  T[]
> {
  if (!isIndexedDbAvailable()) return [];
  const rows = await runTx<T[]>(IDB_STORES.RUNS_CACHE, 'readonly', (s) => s.getAll());
  if (!Array.isArray(rows)) return [];
  rows.sort((a, b) => {
    const d = String(b.date || '').localeCompare(String(a.date || ''));
    if (d !== 0) return d;
    return String(b.startTime || '').localeCompare(String(a.startTime || ''));
  });
  return rows;
}

export async function idbReplaceCachedRuns<T extends CachedRunRecord>(runs: T[]): Promise<void> {
  if (!isIndexedDbAvailable()) return;
  await runTx<void>(IDB_STORES.RUNS_CACHE, 'readwrite', (store) => {
    store.clear();
    for (const run of runs) {
      if (run && typeof run.id === 'string') {
        store.put(run);
      }
    }
  });
}

// ---------------- 4. SYNC OUTBOX STORE ----------------

export async function idbGetAllOutboxItems(): Promise<SyncOutboxItem[]> {
  if (!isIndexedDbAvailable()) return [];
  const rows = await runTx<SyncOutboxItem[]>(IDB_STORES.SYNC_OUTBOX, 'readonly', (s) => s.getAll());
  const list = Array.isArray(rows) ? rows : [];
  list.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  return list;
}

export async function idbPutOutboxItem(item: SyncOutboxItem): Promise<void> {
  if (!isIndexedDbAvailable()) return;
  await runTx<void>(IDB_STORES.SYNC_OUTBOX, 'readwrite', (s) => {
    s.put(item);
  });
}

export async function idbDeleteOutboxItem(id: string): Promise<void> {
  if (!isIndexedDbAvailable()) return;
  await runTx<void>(IDB_STORES.SYNC_OUTBOX, 'readwrite', (s) => {
    s.delete(id);
  });
}

// ---------------- 5. STATS SNAPSHOTS STORE (SEGMENTED ALL / RUN / TRAIL) ----------------

function getMondayLocal(date: Date): Date {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const day = d.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + diff);
  d.setHours(0, 0, 0, 0);
  return d;
}

export function isRunTrailModality(run: { type?: string; modality?: string }): boolean {
  return run.modality === 'trail' || run.type === 'Trail';
}

function emptyBucket(): MonthlyStatsBucket {
  return {
    weekKm: 0,
    monthKm: 0,
    totalKm: 0,
    avgPace: 0,
    bestPace: 0,
    maxDistance: 0,
    totalRuns: 0,
    monthRuns: 0,
    totalElevation: 0,
    monthElevation: 0,
  };
}

function computeBucket(
  runs: Array<{
    date: string;
    distance: number;
    timeSeconds: number;
    paceSeconds: number;
    elevationGain?: number;
  }>,
  now: Date
): MonthlyStatsBucket {
  if (runs.length === 0) return emptyBucket();

  const currentMondayMs = getMondayLocal(now).getTime();
  const currentYear = now.getFullYear();
  const currentMonth = now.getMonth();

  let weekKm = 0;
  let monthKm = 0;
  let totalKm = 0;
  let totalTimeSec = 0;
  let bestPace = Infinity;
  let maxDistance = 0;
  let monthRuns = 0;
  let totalElevation = 0;
  let monthElevation = 0;

  for (const r of runs) {
    const parts = String(r.date || '').split('-').map(Number);
    if (parts.length !== 3 || parts.some(Number.isNaN)) continue;
    const [y, m, d] = parts;
    const rDate = new Date(y, m - 1, d);

    const dist = Number(r.distance) || 0;
    const timeSec = Number(r.timeSeconds) || 0;
    const paceSec = Number(r.paceSeconds) || (dist > 0 ? timeSec / dist : 0);
    const ele = typeof r.elevationGain === 'number' && r.elevationGain > 0 ? r.elevationGain : 0;

    totalKm += dist;
    totalTimeSec += timeSec;
    totalElevation += ele;
    if (dist > maxDistance) maxDistance = dist;
    if (paceSec > 0 && paceSec < bestPace) bestPace = paceSec;

    if (getMondayLocal(rDate).getTime() === currentMondayMs) {
      weekKm += dist;
    }

    if (y === currentYear && m - 1 === currentMonth) {
      monthKm += dist;
      monthRuns += 1;
      monthElevation += ele;
    }
  }

  return {
    weekKm,
    monthKm,
    totalKm,
    avgPace: totalKm > 0 ? totalTimeSec / totalKm : 0,
    bestPace: bestPace === Infinity ? 0 : bestPace,
    maxDistance,
    totalRuns: runs.length,
    monthRuns,
    totalElevation: Math.round(totalElevation),
    monthElevation: Math.round(monthElevation),
  };
}

export function computeSegmentedMonthlyStats<
  T extends {
    date: string;
    distance: number;
    timeSeconds: number;
    paceSeconds: number;
    type?: string;
    modality?: string;
    elevationGain?: number;
  },
>(runs: T[], now = new Date()): MonthlyStatsSummarySnapshot {
  const trailRuns = runs.filter((r) => isRunTrailModality(r));
  const roadRuns = runs.filter((r) => !isRunTrailModality(r));

  return {
    key: 'monthly_stats_summary',
    updatedAt: now.toISOString(),
    all: computeBucket(runs, now),
    run: computeBucket(roadRuns, now),
    trail: computeBucket(trailRuns, now),
  };
}

export async function idbSaveMonthlyStatsSummary<
  T extends {
    date: string;
    distance: number;
    timeSeconds: number;
    paceSeconds: number;
    type?: string;
    modality?: string;
    elevationGain?: number;
  },
>(runs: T[]): Promise<MonthlyStatsSummarySnapshot> {
  const snapshot = computeSegmentedMonthlyStats(runs);
  if (isIndexedDbAvailable()) {
    try {
      await runTx<void>(IDB_STORES.STATS_SNAPSHOTS, 'readwrite', (s) => {
        s.put(snapshot);
      });
    } catch {
      // Non-blocking snapshot cache write
    }
  }
  return snapshot;
}

export async function idbGetMonthlyStatsSummary(): Promise<MonthlyStatsSummarySnapshot | null> {
  if (!isIndexedDbAvailable()) return null;
  try {
    const snap = await runTx<MonthlyStatsSummarySnapshot | undefined>(
      IDB_STORES.STATS_SNAPSHOTS,
      'readonly',
      (s) => s.get('monthly_stats_summary')
    );
    return snap ?? null;
  } catch {
    return null;
  }
}

// ---------------- 6. GENERIC APP KV STORE ----------------

export async function idbGetKv<T = unknown>(key: string): Promise<T | null> {
  if (!isIndexedDbAvailable()) return null;
  try {
    const rec = await runTx<AppKvRecord | undefined>(IDB_STORES.APP_KV, 'readonly', (s) =>
      s.get(key)
    );
    return rec ? (rec.value as T) : null;
  } catch {
    return null;
  }
}

export async function idbSetKv(key: string, value: unknown): Promise<void> {
  if (!isIndexedDbAvailable()) return;
  await runTx<void>(IDB_STORES.APP_KV, 'readwrite', (s) => {
    s.put({ key, value, updatedAt: Date.now() } satisfies AppKvRecord);
  });
}

export async function idbDeleteKv(key: string): Promise<void> {
  if (!isIndexedDbAvailable()) return;
  await runTx<void>(IDB_STORES.APP_KV, 'readwrite', (s) => {
    s.delete(key);
  });
}

// ---------------- 7. ZERO-LOSS AUTOMATIC MIGRATION FROM LEGACY STORAGE ----------------

async function migrateLegacyPhotoDb(): Promise<void> {
  if (!isIndexedDbAvailable()) return;
  const alreadyMigrated = await idbGetKv<boolean>('legacy_photo_db_migrated_v1');
  if (alreadyMigrated) return;

  try {
    await new Promise<void>((resolve) => {
      const req = window.indexedDB.open('corridas_de_rua_photos_db');
      req.onerror = () => resolve();
      req.onupgradeneeded = () => {
        // Legacy DB didn't exist before — abort upgrade to avoid creating empty legacy DB
        req.transaction?.abort();
      };
      req.onsuccess = () => {
        const legacyDb = req.result;
        const hasPhotos = legacyDb.objectStoreNames.contains('photos');
        const hasMeta = legacyDb.objectStoreNames.contains('meta');
        if (!hasPhotos && !hasMeta) {
          legacyDb.close();
          resolve();
          return;
        }
        const storeNames: string[] = [];
        if (hasPhotos) storeNames.push('photos');
        if (hasMeta) storeNames.push('meta');
        const tx = legacyDb.transaction(storeNames, 'readonly');
        let photos: StoredRunPhotoRecord[] = [];
        let avatarVal: string | null = null;

        if (hasPhotos) {
          const pReq = tx.objectStore('photos').getAll();
          pReq.onsuccess = () => {
            if (Array.isArray(pReq.result)) photos = pReq.result as StoredRunPhotoRecord[];
          };
        }
        if (hasMeta) {
          const mReq = tx.objectStore('meta').get('profile_avatar');
          mReq.onsuccess = () => {
            if (typeof mReq.result?.value === 'string') avatarVal = mReq.result.value;
          };
        }

        tx.oncomplete = () => {
          legacyDb.close();
          void (async () => {
            if (photos.length > 0) {
              await idbMergePhotos(photos);
            }
            if (avatarVal) {
              const existing = await idbGetKv<string>('profile_avatar');
              if (!existing) await idbSetKv('profile_avatar', avatarVal);
            }
            await idbSetKv('legacy_photo_db_migrated_v1', true);
            resolve();
          })();
        };
        tx.onerror = () => {
          legacyDb.close();
          resolve();
        };
      };
    });
  } catch {
    // Non-fatal
  }
}

/**
 * Automatically migrates heavy legacy keys from localStorage into IndexedDB on app startup,
 * removing heavy payloads from localStorage ONLY after IndexedDB commits successfully.
 * Lightweight UI keys (`theme`, `language`, `installation_id`) remain in localStorage.
 */
export function migrateLegacyLocalStorageToIndexedDb(): Promise<void> {
  if (!isIndexedDbAvailable()) return Promise.resolve();
  if (migrationPromise) return migrationPromise;

  migrationPromise = (async () => {
    try {
      await openAppDb();
      await migrateLegacyPhotoDb();

      // 1. Migrate legacy runs into runs_cache + monthly_stats_summary
      const legacyRunsRaw = window.localStorage.getItem('corridas_de_rua_runs_v1');
      if (legacyRunsRaw) {
        try {
          const parsed = JSON.parse(legacyRunsRaw);
          if (Array.isArray(parsed)) {
            const validRuns = parsed.filter(
              (r): r is CachedRunRecord =>
                Boolean(r) &&
                typeof r.id === 'string' &&
                typeof r.date === 'string' &&
                typeof r.distance === 'number' &&
                r.distance > 0
            );
            const existingCached = await idbGetAllCachedRuns();
            if (validRuns.length > 0) {
              const mergedMap = new Map<string, CachedRunRecord>();
              for (const r of existingCached) mergedMap.set(r.id, r);
              for (const r of validRuns) mergedMap.set(r.id, r);
              const mergedList = Array.from(mergedMap.values());
              await idbReplaceCachedRuns(mergedList);
              await idbSaveMonthlyStatsSummary(mergedList);
            }
            window.localStorage.removeItem('corridas_de_rua_runs_v1');
          }
        } catch {
          // Keep legacy key untouched if corrupt or write failed
        }
      }

      // 2. Migrate pending deletes & telemetry pings into sync_outbox
      const legacyDeletesRaw = window.localStorage.getItem('corridas_de_rua_pending_deletes_v1');
      if (legacyDeletesRaw) {
        try {
          const ids = JSON.parse(legacyDeletesRaw);
          if (Array.isArray(ids)) {
            for (const runId of ids) {
              if (typeof runId === 'string' && runId) {
                await idbPutOutboxItem({
                  id: `delete_run:${runId}`,
                  action: 'delete_run',
                  payload: { runId },
                  status: 'pending',
                  retryCount: 0,
                  lastError: null,
                  createdAt: new Date().toISOString(),
                });
              }
            }
            window.localStorage.removeItem('corridas_de_rua_pending_deletes_v1');
          }
        } catch {
          // Non-fatal
        }
      }

      const legacyPingsRaw = window.localStorage.getItem('corridas_de_rua_pending_pings_v1');
      if (legacyPingsRaw) {
        try {
          const pings = JSON.parse(legacyPingsRaw);
          if (Array.isArray(pings) && pings.length > 0) {
            await idbPutOutboxItem({
              id: `telemetry_ping:migrated_${Date.now()}`,
              action: 'telemetry_ping',
              payload: { count: Math.min(50, pings.length) },
              status: 'pending',
              retryCount: 0,
              lastError: null,
              createdAt: new Date().toISOString(),
            });
          }
          window.localStorage.removeItem('corridas_de_rua_pending_pings_v1');
        } catch {
          // Non-fatal
        }
      }

      // 3. Migrate remaining heavy blobs into app_kv and clean them from localStorage
      for (const key of LEGACY_HEAVY_STORAGE_KEYS) {
        if (
          key === 'corridas_de_rua_runs_v1' ||
          key === 'corridas_de_rua_pending_deletes_v1' ||
          key === 'corridas_de_rua_pending_pings_v1'
        ) {
          continue;
        }
        const raw = window.localStorage.getItem(key);
        if (!raw) continue;
        try {
          const parsed = JSON.parse(raw);
          await idbSetKv(key, parsed);
          // Only remove oversized blobs (> 20KB) immediately to avoid breaking sync lazy state initializers
          // while ensuring large post/photo/plan payloads never hit localStorage 5MB quota
          if (raw.length > 20_480) {
            window.localStorage.removeItem(key);
          }
        } catch {
          // Non-fatal
        }
      }
    } catch {
      // Never block app boot if IndexedDB is blocked in private mode
    }
  })();

  return migrationPromise;
}
