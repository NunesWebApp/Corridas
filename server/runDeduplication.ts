/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export const RUN_ID_RE = /^[a-zA-Z0-9_.:-]{1,100}$/;
export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
export const START_TIME_RE = /^\d{2}:\d{2}(:\d{2})?$/;
export const STRAVA_URL_RE = /^https:\/\/www\.strava\.com\/activities\/\d+$/;
export const STRAVA_ID_RE = /^\d{1,40}$/;

export const ALLOWED_WORKOUT_TYPES = new Set([
  'Treino',
  'Leve',
  'Longão',
  'Intervalado',
  'Ritmo',
  'Prova',
  'Trail',
]);
export const ALLOWED_WEATHER = new Set(['Sol', 'Chuva', 'Vento']);
export const ALLOWED_RUN_SOURCES = new Set([
  'manual',
  'strava_file',
  'strava_api',
  'gps_live',
  'fit',
  'gpx',
  'tcx',
  'csv',
]);

export const DUPLICATE_TIME_WINDOW_MS = 5 * 60 * 1000; // ±5 minutes (300,000 ms)
export const DUPLICATE_DISTANCE_TOLERANCE_RATIO = 0.1; // ±10%

export interface SanitizedLap {
  distanceKm: number;
  timeSeconds: number;
  paceSeconds: number;
}

export interface SanitizedSegment {
  distanceKm: number;
  timeSeconds: number;
}

export interface SanitizedRunRecord {
  id: string;
  date: string;
  startTime: string | null;
  distance: number;
  timeSeconds: number;
  paceSeconds: number;
  type: string;
  notes: string | null;
  elevationGain: number | null;
  temperature: number | null;
  weather: string | null;
  avgHr: number | null;
  maxHr: number | null;
  avgCadence: number | null;
  maxCadence: number | null;
  avgWatts: number | null;
  gapPaceSeconds: number | null;
  laps: SanitizedLap[] | null;
  warmup: SanitizedSegment | null;
  cooldown: SanitizedSegment | null;
  shoeId: string | null;
  planWorkoutId: string | null;
  stravaActivityId: string | null;
  stravaUrl: string | null;
  summaryPolyline: string | null;
  source: string | null;
}

export interface DeduplicationCandidate {
  id: string;
  date: string;
  startTime?: string | null;
  distance: number;
  timeSeconds?: number;
  stravaActivityId?: string | number | null;
  elevationGain?: number | null;
  avgHr?: number | null;
  maxHr?: number | null;
  avgCadence?: number | null;
  maxCadence?: number | null;
  avgWatts?: number | null;
  gapPaceSeconds?: number | null;
  summaryPolyline?: string | null;
  stravaUrl?: string | null;
  notes?: string | null;
  source?: string | null;
}

export interface DuplicateCheckResult<T extends DeduplicationCandidate = DeduplicationCandidate> {
  isDuplicate: boolean;
  existingRun?: T;
  message?: string;
}

/**
 * Normalizes a workout date (`YYYY-MM-DD`) and optional start time (`HH:mm` or `HH:mm:ss`)
 * or ISO timestamp string into UTC milliseconds since epoch.
 */
export function normalizeRunStartUtcMs(
  date: string,
  startTime?: string | null
): { utcMs: number | null; hasExplicitTime: boolean } {
  const cleanDate = typeof date === 'string' ? date.trim() : '';
  if (!cleanDate) return { utcMs: null, hasExplicitTime: false };

  // Handle full ISO timestamp if passed directly
  if (cleanDate.includes('T')) {
    const parsed = Date.parse(cleanDate);
    if (Number.isFinite(parsed)) {
      return { utcMs: parsed, hasExplicitTime: true };
    }
  }

  const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(cleanDate);
  if (!dateMatch) return { utcMs: null, hasExplicitTime: false };

  const year = Number(dateMatch[1]);
  const month = Number(dateMatch[2]);
  const day = Number(dateMatch[3]);

  const cleanTime = typeof startTime === 'string' ? startTime.trim() : '';
  const timeMatch = /^(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(cleanTime);
  if (timeMatch) {
    const hours = Number(timeMatch[1]);
    const minutes = Number(timeMatch[2]);
    const seconds = timeMatch[3] ? Number(timeMatch[3]) : 0;
    if (hours >= 0 && hours <= 23 && minutes >= 0 && minutes <= 59 && seconds >= 0 && seconds <= 59) {
      return {
        utcMs: Date.UTC(year, month - 1, day, hours, minutes, seconds),
        hasExplicitTime: true,
      };
    }
  }

  return {
    utcMs: Date.UTC(year, month - 1, day, 0, 0, 0),
    hasExplicitTime: false,
  };
}

export function formatDuplicateRunDateTime(date: string, startTime?: string | null): string {
  const dateParts = /^(\d{4})-(\d{2})-(\d{2})$/.exec((date || '').trim());
  const brDate = dateParts ? `${dateParts[3]}/${dateParts[2]}/${dateParts[1]}` : date;
  const cleanTime = typeof startTime === 'string' && startTime.trim() ? startTime.trim().slice(0, 5) : '';
  return cleanTime ? `${brDate} às ${cleanTime}` : brDate;
}

export function isWithinDistanceTolerance(distanceA: number, distanceB: number): boolean {
  if (!Number.isFinite(distanceA) || !Number.isFinite(distanceB) || distanceA <= 0 || distanceB <= 0) {
    return false;
  }
  const maxDist = Math.max(distanceA, distanceB);
  return Math.abs(distanceA - distanceB) / maxDist <= DUPLICATE_DISTANCE_TOLERANCE_RATIO;
}

/**
 * Centralized workout deduplication engine:
 * - Same run ID is treated as an in-place edit (NOT a cross-source duplicate).
 * - Exact stravaActivityId match on a different record ID counts as duplicate.
 * - Normalizes start date/time to UTC ms and checks:
 *   1) Start timestamp difference within ±5 minutes (300,000 ms)
 *   2) Distance within ±10% tolerance
 * - When neither record has an explicit startTime on the same date, requires both ±10% distance
 *   and ±5% duration match to prevent false positives on two distinct same-day manual runs.
 */
export function findDuplicateRun<T extends DeduplicationCandidate>(
  incoming: DeduplicationCandidate,
  existingRuns: T[]
): DuplicateCheckResult<T> {
  const incomingUtc = normalizeRunStartUtcMs(incoming.date, incoming.startTime);
  const incomingStravaId =
    incoming.stravaActivityId !== undefined && incoming.stravaActivityId !== null
      ? String(incoming.stravaActivityId).trim()
      : '';

  for (const existing of existingRuns) {
    if (!existing) continue;
    // Updating the exact same record ID is an edit, not a duplicate insertion
    if (existing.id === incoming.id) continue;

    const existingStravaId =
      existing.stravaActivityId !== undefined && existing.stravaActivityId !== null
        ? String(existing.stravaActivityId).trim()
        : '';

    if (incomingStravaId && existingStravaId && incomingStravaId === existingStravaId) {
      return {
        isDuplicate: true,
        existingRun: existing,
        message: `Treino já cadastrado em ${formatDuplicateRunDateTime(existing.date, existing.startTime)}`,
      };
    }

    if (!isWithinDistanceTolerance(incoming.distance, existing.distance)) {
      continue;
    }

    const existingUtc = normalizeRunStartUtcMs(existing.date, existing.startTime);
    if (incomingUtc.utcMs === null || existingUtc.utcMs === null) {
      continue;
    }

    if (incomingUtc.hasExplicitTime && existingUtc.hasExplicitTime) {
      const diffMs = Math.abs(incomingUtc.utcMs - existingUtc.utcMs);
      if (diffMs <= DUPLICATE_TIME_WINDOW_MS) {
        return {
          isDuplicate: true,
          existingRun: existing,
          message: `Treino já cadastrado em ${formatDuplicateRunDateTime(existing.date, existing.startTime)}`,
        };
      }
      continue;
    }

    // Fallback when one or both records have no explicit HH:mm startTime:
    // Require exact same date + distance within ±10% + duration within ±5%
    if (incoming.date === existing.date) {
      const tIn = Number(incoming.timeSeconds || 0);
      const tEx = Number(existing.timeSeconds || 0);
      if (tIn > 0 && tEx > 0) {
        const timeRatio = Math.abs(tIn - tEx) / Math.max(tIn, tEx);
        if (timeRatio <= 0.05) {
          return {
            isDuplicate: true,
            existingRun: existing,
            message: `Treino já cadastrado em ${formatDuplicateRunDateTime(existing.date, existing.startTime)}`,
          };
        }
      }
    }
  }

  return { isDuplicate: false };
}

function sanitizeSegment(raw: unknown): SanitizedSegment | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const distanceKm = Number(obj.distanceKm);
  const timeSeconds = Number(obj.timeSeconds);
  if (!Number.isFinite(distanceKm) || distanceKm <= 0 || distanceKm > 100) return null;
  if (!Number.isFinite(timeSeconds) || timeSeconds <= 0 || timeSeconds > 86400) return null;
  return { distanceKm, timeSeconds };
}

/**
 * Shared sanitizer for run payloads coming from `/api/cloud-runs` and `/api/runs/sync`.
 */
export function sanitizeRunRecord(raw: unknown): SanitizedRunRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;

  const id = typeof r.id === 'string' ? r.id.trim() : '';
  if (!RUN_ID_RE.test(id)) return null;

  const date = typeof r.date === 'string' ? r.date.trim() : '';
  if (!DATE_RE.test(date)) return null;

  const distance = Number(r.distance);
  if (!Number.isFinite(distance) || distance <= 0 || distance > 500) return null;

  let timeSeconds = Number(r.timeSeconds);
  let paceSeconds = Number(r.paceSeconds);
  if (Number.isFinite(timeSeconds) && timeSeconds > 0 && timeSeconds <= 604800) {
    paceSeconds = timeSeconds / distance;
  } else if (Number.isFinite(paceSeconds) && paceSeconds > 0 && paceSeconds <= 7200) {
    timeSeconds = paceSeconds * distance;
  } else {
    return null;
  }

  const type = typeof r.type === 'string' && ALLOWED_WORKOUT_TYPES.has(r.type) ? r.type : 'Treino';
  const startTime =
    typeof r.startTime === 'string' && START_TIME_RE.test(r.startTime.trim())
      ? r.startTime.trim().slice(0, 5)
      : null;

  const notes =
    typeof r.notes === 'string' && r.notes.trim() ? r.notes.trim().slice(0, 2000) : null;

  const rawEle = Number(r.elevationGain);
  const elevationGain =
    r.elevationGain !== null &&
    r.elevationGain !== undefined &&
    r.elevationGain !== '' &&
    Number.isFinite(rawEle) &&
    rawEle >= 0 &&
    rawEle <= 15000
      ? Math.round(rawEle)
      : null;

  const rawTemp = Number(r.temperature);
  const temperature =
    r.temperature !== null &&
    r.temperature !== undefined &&
    r.temperature !== '' &&
    Number.isFinite(rawTemp) &&
    rawTemp >= -30 &&
    rawTemp <= 65
      ? Math.round(rawTemp * 10) / 10
      : null;

  const weather =
    typeof r.weather === 'string' && ALLOWED_WEATHER.has(r.weather) ? r.weather : null;

  const rawAvgHr = Number(r.avgHr);
  const avgHr =
    r.avgHr !== null &&
    r.avgHr !== undefined &&
    r.avgHr !== '' &&
    Number.isFinite(rawAvgHr) &&
    rawAvgHr >= 40 &&
    rawAvgHr <= 240
      ? Math.round(rawAvgHr)
      : null;

  const rawMaxHr = Number(r.maxHr);
  const maxHr =
    r.maxHr !== null &&
    r.maxHr !== undefined &&
    r.maxHr !== '' &&
    Number.isFinite(rawMaxHr) &&
    rawMaxHr >= 50 &&
    rawMaxHr <= 250 &&
    (avgHr === null || rawMaxHr >= avgHr)
      ? Math.round(rawMaxHr)
      : null;

  const rawAvgCad = Number(r.avgCadence);
  const avgCadence =
    r.avgCadence !== null &&
    r.avgCadence !== undefined &&
    r.avgCadence !== '' &&
    Number.isFinite(rawAvgCad) &&
    rawAvgCad >= 80 &&
    rawAvgCad <= 260
      ? Math.round(rawAvgCad)
      : null;

  const rawMaxCad = Number(r.maxCadence);
  const maxCadence =
    r.maxCadence !== null &&
    r.maxCadence !== undefined &&
    r.maxCadence !== '' &&
    Number.isFinite(rawMaxCad) &&
    rawMaxCad >= 80 &&
    rawMaxCad <= 280 &&
    (avgCadence === null || rawMaxCad >= avgCadence)
      ? Math.round(rawMaxCad)
      : null;

  const rawAvgWatts = Number(r.avgWatts);
  const avgWatts =
    r.avgWatts !== null &&
    r.avgWatts !== undefined &&
    r.avgWatts !== '' &&
    Number.isFinite(rawAvgWatts) &&
    rawAvgWatts >= 40 &&
    rawAvgWatts <= 1000
      ? Math.round(rawAvgWatts)
      : null;

  const rawGap = Number(r.gapPaceSeconds);
  const gapPaceSeconds =
    r.gapPaceSeconds !== null &&
    r.gapPaceSeconds !== undefined &&
    r.gapPaceSeconds !== '' &&
    Number.isFinite(rawGap) &&
    rawGap >= 120 &&
    rawGap <= 1800
      ? Math.round(rawGap * 10) / 10
      : null;

  let laps: SanitizedLap[] | null = null;
  if (Array.isArray(r.laps) && r.laps.length > 0) {
    const cleanLaps: SanitizedLap[] = [];
    for (const item of r.laps.slice(0, 200)) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Record<string, unknown>;
      const d = Number(obj.distanceKm);
      const t = Number(obj.timeSeconds);
      if (!Number.isFinite(d) || d <= 0 || d > 100) continue;
      if (!Number.isFinite(t) || t <= 0 || t > 86400) continue;
      const pRaw = Number(obj.paceSeconds);
      const p = Number.isFinite(pRaw) && pRaw > 0 && pRaw <= 7200 ? pRaw : t / d;
      cleanLaps.push({ distanceKm: d, timeSeconds: t, paceSeconds: p });
    }
    if (cleanLaps.length > 0) laps = cleanLaps;
  }

  const warmup = sanitizeSegment(r.warmup);
  const cooldown = sanitizeSegment(r.cooldown);

  const shoeId =
    typeof r.shoeId === 'string' && r.shoeId.trim() ? r.shoeId.trim().slice(0, 100) : null;
  const planWorkoutId =
    typeof r.planWorkoutId === 'string' && r.planWorkoutId.trim()
      ? r.planWorkoutId.trim().slice(0, 150)
      : null;
  const stravaActivityId =
    typeof r.stravaActivityId === 'string' && STRAVA_ID_RE.test(r.stravaActivityId.trim())
      ? r.stravaActivityId.trim()
      : null;
  const stravaUrl =
    typeof r.stravaUrl === 'string' && STRAVA_URL_RE.test(r.stravaUrl.trim())
      ? r.stravaUrl.trim()
      : null;
  const summaryPolyline =
    typeof r.summaryPolyline === 'string' && r.summaryPolyline.length > 0
      ? r.summaryPolyline.slice(0, 10000)
      : null;
  const source =
    typeof r.source === 'string' && ALLOWED_RUN_SOURCES.has(r.source) ? r.source : null;

  return {
    id,
    date,
    startTime,
    distance,
    timeSeconds,
    paceSeconds,
    type,
    notes,
    elevationGain,
    temperature,
    weather,
    avgHr,
    maxHr,
    avgCadence,
    maxCadence,
    avgWatts,
    gapPaceSeconds,
    laps,
    warmup,
    cooldown,
    shoeId,
    planWorkoutId,
    stravaActivityId,
    stravaUrl,
    summaryPolyline,
    source,
  };
}
