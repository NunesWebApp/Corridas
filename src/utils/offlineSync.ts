/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  idbDeleteOutboxItem,
  idbGetAllOutboxItems,
  idbPutOutboxItem,
  isIndexedDbAvailable,
  type SyncOutboxAction,
  type SyncOutboxItem,
} from '../lib/indexedDb';

export const APP_VERSION = '2.1.0';
const INSTALLATION_ID_KEY = 'installation_id';
const LEGACY_INSTALLATION_ID_KEY = 'corridas_de_rua_installation_id_v1';
const MAX_PENDING_PINGS = 50;
const MAX_SYNC_BATCH = 200;
const MAX_OUTBOX_RETRIES = 6;

export type AppPlatform = 'ios' | 'android' | 'desktop';

let outboxProcessingPromise: Promise<number> | null = null;

function generateUuidV4(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function getOrCreateInstallationId(): string {
  if (typeof window === 'undefined') return '';
  try {
    const existing =
      window.localStorage.getItem(INSTALLATION_ID_KEY) ||
      window.localStorage.getItem(LEGACY_INSTALLATION_ID_KEY);
    if (existing && /^[a-zA-Z0-9-]{16,64}$/.test(existing)) {
      if (!window.localStorage.getItem(INSTALLATION_ID_KEY)) {
        window.localStorage.setItem(INSTALLATION_ID_KEY, existing);
      }
      return existing;
    }
    const created = generateUuidV4();
    window.localStorage.setItem(INSTALLATION_ID_KEY, created);
    window.localStorage.setItem(LEGACY_INSTALLATION_ID_KEY, created);
    return created;
  } catch {
    return '';
  }
}

export function isStandalonePWA(): boolean {
  if (typeof window === 'undefined') return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return (
    window.matchMedia?.('(display-mode: standalone)').matches === true ||
    nav.standalone === true
  );
}

export function detectPlatform(): AppPlatform {
  if (typeof window === 'undefined') return 'desktop';
  const ua = window.navigator.userAgent || '';
  const platform = (window.navigator.platform || '').toLowerCase();
  const maxTouchPoints = window.navigator.maxTouchPoints || 0;

  if (/android/i.test(ua)) return 'android';
  if (/iPad|iPhone|iPod/i.test(ua) || (platform.includes('mac') && maxTouchPoints > 1)) {
    return 'ios';
  }
  return 'desktop';
}

// ---------------- OUTBOX PATTERN (IndexedDB sync_outbox) ----------------

export async function enqueueOutboxAction(
  action: SyncOutboxAction,
  payload: unknown,
  customId?: string
): Promise<SyncOutboxItem> {
  const item: SyncOutboxItem = {
    id: customId || `${action}:${Date.now()}:${generateUuidV4().slice(0, 8)}`,
    action,
    payload,
    status: 'pending',
    retryCount: 0,
    lastError: null,
    createdAt: new Date().toISOString(),
  };

  if (isIndexedDbAvailable()) {
    try {
      await idbPutOutboxItem(item);
    } catch {
      // Non-blocking fallback
    }
  }
  return item;
}

export async function getOutboxItems(): Promise<SyncOutboxItem[]> {
  if (!isIndexedDbAvailable()) return [];
  try {
    return await idbGetAllOutboxItems();
  } catch {
    return [];
  }
}

export async function getPendingOutboxCount(): Promise<number> {
  const items = await getOutboxItems();
  return items.filter((item) => item.status === 'pending' || item.status === 'failed').length;
}

async function executeOutboxItem(item: SyncOutboxItem): Promise<boolean> {
  const installationId = getOrCreateInstallationId();

  switch (item.action) {
    case 'telemetry_ping': {
      const payload = (item.payload || {}) as { count?: number };
      return postTelemetryPing(Number(payload.count) || 1);
    }
    case 'delete_run': {
      const payload = (item.payload || {}) as { runId?: string };
      if (!payload.runId || !installationId) return true;
      const response = await fetch(`/api/runs/sync/${encodeURIComponent(payload.runId)}`, {
        method: 'DELETE',
        headers: {
          'X-Installation-Id': installationId,
        },
      });
      return response.ok || response.status === 404;
    }
    case 'sync_runs': {
      const payload = (item.payload || {}) as { runs?: Array<{ id: string }> };
      const runs = Array.isArray(payload.runs) ? payload.runs : [];
      if (runs.length === 0 || !installationId) return true;
      const response = await fetch('/api/runs/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          installation_id: installationId,
          is_pwa: isStandalonePWA(),
          platform: detectPlatform(),
          app_version: APP_VERSION,
          runs: runs.slice(0, MAX_SYNC_BATCH),
        }),
      });
      return response.ok;
    }
    case 'save_streams': {
      const payload = (item.payload || {}) as { runId?: string; streams?: Record<string, unknown> };
      if (!payload.runId || !payload.streams) return true;
      const response = await fetch(`/api/runs/${encodeURIComponent(payload.runId)}/streams`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        credentials: 'include',
        body: JSON.stringify(payload.streams),
      });
      return response.ok || response.status === 404;
    }
    case 'save_biometrics': {
      const response = await fetch('/api/athlete/biometrics', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        credentials: 'include',
        body: JSON.stringify(item.payload || {}),
      });
      return response.ok;
    }
    case 'save_zones': {
      const response = await fetch('/api/athlete/zones', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        credentials: 'include',
        body: JSON.stringify(item.payload || {}),
      });
      return response.ok;
    }
    case 'save_prescribed': {
      const response = await fetch('/api/workouts/prescribed', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        credentials: 'include',
        body: JSON.stringify(item.payload || {}),
      });
      return response.ok;
    }
    default:
      return true;
  }
}

/**
 * Processes all pending and retryable failed entries in IndexedDB `sync_outbox`.
 * Safe to invoke concurrently on app boot and on the browser `online` event.
 */
export function processSyncOutbox(): Promise<number> {
  if (typeof window === 'undefined' || !window.navigator.onLine || !isIndexedDbAvailable()) {
    return Promise.resolve(0);
  }
  if (outboxProcessingPromise) return outboxProcessingPromise;

  outboxProcessingPromise = (async () => {
    let processedCount = 0;
    try {
      const items = await idbGetAllOutboxItems();
      for (const item of items) {
        if (!window.navigator.onLine) break;
        if (item.retryCount >= MAX_OUTBOX_RETRIES) continue;

        const syncingItem: SyncOutboxItem = {
          ...item,
          status: 'syncing',
        };
        await idbPutOutboxItem(syncingItem);

        try {
          const ok = await executeOutboxItem(syncingItem);
          if (ok) {
            await idbDeleteOutboxItem(item.id);
            processedCount += 1;
          } else {
            await idbPutOutboxItem({
              ...item,
              status: 'failed',
              retryCount: item.retryCount + 1,
              lastError: 'Servidor retornou erro ao sincronizar item da fila.',
            });
          }
        } catch (err: unknown) {
          await idbPutOutboxItem({
            ...item,
            status: 'failed',
            retryCount: item.retryCount + 1,
            lastError: err instanceof Error ? err.message : 'Erro de rede na sincronização.',
          });
        }
      }
    } finally {
      outboxProcessingPromise = null;
    }
    return processedCount;
  })();

  return outboxProcessingPromise;
}

// ---------------- TELEMETRY & RUN SYNC HELPERS ----------------

async function postTelemetryPing(count: number): Promise<boolean> {
  const installationId = getOrCreateInstallationId();
  if (!installationId || !window.navigator.onLine) return false;

  try {
    const response = await fetch('/api/telemetry/ping', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        installation_id: installationId,
        is_pwa: isStandalonePWA(),
        platform: detectPlatform(),
        app_version: APP_VERSION,
        count: Math.min(MAX_PENDING_PINGS, Math.max(1, count)),
      }),
      keepalive: true,
    });
    return response.ok;
  } catch {
    return false;
  }
}

export async function sendOrQueueTelemetryPing(): Promise<boolean> {
  if (typeof window === 'undefined') return false;

  if (!window.navigator.onLine) {
    await enqueueOutboxAction('telemetry_ping', { count: 1 });
    return false;
  }

  const sent = await postTelemetryPing(1);
  if (sent) {
    void processSyncOutbox();
    return true;
  }

  await enqueueOutboxAction('telemetry_ping', { count: 1 });
  return false;
}

export async function flushPendingTelemetryPings(): Promise<boolean> {
  if (typeof window === 'undefined' || !window.navigator.onLine) return false;
  await processSyncOutbox();
  return true;
}

export async function syncRunsBatch<T extends { id: string }>(runs: T[]): Promise<string[]> {
  if (typeof window === 'undefined' || runs.length === 0) {
    return [];
  }
  const installationId = getOrCreateInstallationId();
  if (!installationId) return [];

  if (!window.navigator.onLine) {
    await enqueueOutboxAction('sync_runs', { runs: runs.slice(0, MAX_SYNC_BATCH) }, 'sync_runs:latest');
    return [];
  }

  const confirmedIds: string[] = [];
  const isPwa = isStandalonePWA();
  const platform = detectPlatform();

  for (let i = 0; i < runs.length; i += MAX_SYNC_BATCH) {
    const chunk = runs.slice(i, i + MAX_SYNC_BATCH);
    try {
      const response = await fetch('/api/runs/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          installation_id: installationId,
          is_pwa: isPwa,
          platform,
          app_version: APP_VERSION,
          runs: chunk,
        }),
      });
      if (!response.ok) {
        await enqueueOutboxAction('sync_runs', { runs: chunk }, `sync_runs:retry_${i}`);
        break;
      }
      const data = (await response.json()) as { ok?: boolean; syncedIds?: unknown };
      if (data?.ok && Array.isArray(data.syncedIds)) {
        for (const id of data.syncedIds) {
          if (typeof id === 'string') confirmedIds.push(id);
        }
      }
    } catch {
      await enqueueOutboxAction('sync_runs', { runs: chunk }, `sync_runs:retry_${i}`);
      break;
    }
  }

  return confirmedIds;
}

export async function deleteSyncedRun(runId: string): Promise<boolean> {
  if (typeof window === 'undefined' || !runId) return false;
  const installationId = getOrCreateInstallationId();
  if (!installationId) return false;

  if (!window.navigator.onLine) {
    await enqueueOutboxAction('delete_run', { runId }, `delete_run:${runId}`);
    return false;
  }

  try {
    const response = await fetch(`/api/runs/sync/${encodeURIComponent(runId)}`, {
      method: 'DELETE',
      headers: {
        'X-Installation-Id': installationId,
      },
    });
    if (response.ok) return true;
  } catch {
    // Queue in IndexedDB outbox for retry when back online
  }

  await enqueueOutboxAction('delete_run', { runId }, `delete_run:${runId}`);
  return false;
}

export async function flushPendingDeletes(): Promise<void> {
  if (typeof window === 'undefined' || !window.navigator.onLine) return;
  await processSyncOutbox();
}
