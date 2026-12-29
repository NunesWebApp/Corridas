/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export const APP_VERSION = '2.0.0';
const INSTALLATION_ID_KEY = 'corridas_de_rua_installation_id_v1';
const PENDING_PINGS_KEY = 'corridas_de_rua_pending_pings_v1';
const PENDING_DELETES_KEY = 'corridas_de_rua_pending_deletes_v1';
const MAX_PENDING_PINGS = 50;
const MAX_SYNC_BATCH = 200;

export type AppPlatform = 'ios' | 'android' | 'desktop';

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
    const existing = window.localStorage.getItem(INSTALLATION_ID_KEY);
    if (existing && /^[a-zA-Z0-9-]{16,64}$/.test(existing)) {
      return existing;
    }
    const created = generateUuidV4();
    window.localStorage.setItem(INSTALLATION_ID_KEY, created);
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

function readStringQueue(key: string): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : [];
  } catch {
    return [];
  }
}

function writeStringQueue(key: string, items: string[]): void {
  if (typeof window === 'undefined') return;
  try {
    if (items.length === 0) {
      window.localStorage.removeItem(key);
    } else {
      window.localStorage.setItem(key, JSON.stringify(items));
    }
  } catch {
    // Ignore storage quota errors
  }
}

function queueOfflinePing(timestampIso: string): void {
  const queue = readStringQueue(PENDING_PINGS_KEY);
  queue.push(timestampIso);
  writeStringQueue(PENDING_PINGS_KEY, queue.slice(-MAX_PENDING_PINGS));
}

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
  const queued = readStringQueue(PENDING_PINGS_KEY);
  const nowIso = new Date().toISOString();

  if (!window.navigator.onLine) {
    queueOfflinePing(nowIso);
    return false;
  }

  const totalCount = Math.min(MAX_PENDING_PINGS, 1 + queued.length);
  const sent = await postTelemetryPing(totalCount);
  if (sent) {
    writeStringQueue(PENDING_PINGS_KEY, []);
    return true;
  }

  queueOfflinePing(nowIso);
  return false;
}

export async function flushPendingTelemetryPings(): Promise<boolean> {
  if (typeof window === 'undefined' || !window.navigator.onLine) return false;
  const queued = readStringQueue(PENDING_PINGS_KEY);
  if (queued.length === 0) return true;

  const sent = await postTelemetryPing(queued.length);
  if (sent) {
    writeStringQueue(PENDING_PINGS_KEY, []);
    return true;
  }
  return false;
}

export async function syncRunsBatch<T extends { id: string }>(runs: T[]): Promise<string[]> {
  if (typeof window === 'undefined' || runs.length === 0 || !window.navigator.onLine) {
    return [];
  }
  const installationId = getOrCreateInstallationId();
  if (!installationId) return [];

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
      if (!response.ok) break;
      const data = (await response.json()) as { ok?: boolean; syncedIds?: unknown };
      if (data?.ok && Array.isArray(data.syncedIds)) {
        for (const id of data.syncedIds) {
          if (typeof id === 'string') confirmedIds.push(id);
        }
      }
    } catch {
      break;
    }
  }

  return confirmedIds;
}

function queuePendingDelete(runId: string): void {
  const queue = readStringQueue(PENDING_DELETES_KEY);
  if (!queue.includes(runId)) {
    queue.push(runId);
    writeStringQueue(PENDING_DELETES_KEY, queue.slice(-200));
  }
}

export async function deleteSyncedRun(runId: string): Promise<boolean> {
  if (typeof window === 'undefined' || !runId) return false;
  const installationId = getOrCreateInstallationId();
  if (!installationId) return false;

  if (!window.navigator.onLine) {
    queuePendingDelete(runId);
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
    // Queue for retry when back online
  }

  queuePendingDelete(runId);
  return false;
}

export async function flushPendingDeletes(): Promise<void> {
  if (typeof window === 'undefined' || !window.navigator.onLine) return;
  const queue = readStringQueue(PENDING_DELETES_KEY);
  if (queue.length === 0) return;

  const remaining: string[] = [];
  for (const runId of queue) {
    const ok = await deleteSyncedRun(runId);
    if (!ok) remaining.push(runId);
  }
  writeStringQueue(PENDING_DELETES_KEY, remaining);
}
