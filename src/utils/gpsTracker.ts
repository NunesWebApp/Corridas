/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { haversineMeters } from './stravaImport';

export interface GpsPoint {
  lat: number;
  lng: number;
  altitude: number | null;
  accuracy: number;
  timestamp: number;
}

export type GpsSignalLevel = 'searching' | 'strong' | 'medium' | 'weak';

export interface GpsSignalInfo {
  level: GpsSignalLevel;
  label: string;
  accuracyMeters: number | null;
}

export function getGpsSignalInfo(accuracy: number | null): GpsSignalInfo {
  if (accuracy === null || !Number.isFinite(accuracy)) {
    return { level: 'searching', label: 'Buscando sinal', accuracyMeters: null };
  }
  const rounded = Math.round(accuracy);
  if (accuracy <= 12) {
    return { level: 'strong', label: 'Forte', accuracyMeters: rounded };
  }
  if (accuracy <= 25) {
    return { level: 'medium', label: 'Médio', accuracyMeters: rounded };
  }
  return { level: 'weak', label: 'Fraco', accuracyMeters: rounded };
}

/**
 * Noise filter for live GPS tracking:
 * - Rejects points with accuracy worse than maxAccuracyMeters (default 30m)
 * - Rejects unrealistic teleport speed jumps (> 12 m/s ≈ 43.2 km/h)
 * - Ignores tiny drift while standing still (< 2.5m or smaller than 40% of accuracy radius)
 */
export function shouldAcceptGpsPoint(
  prev: GpsPoint | null,
  next: GpsPoint,
  maxAccuracyMeters = 30
): { accept: boolean; distanceMeters: number; elevationDeltaMeters: number } {
  if (
    !Number.isFinite(next.lat) ||
    !Number.isFinite(next.lng) ||
    !Number.isFinite(next.accuracy) ||
    next.accuracy <= 0 ||
    next.accuracy > maxAccuracyMeters
  ) {
    return { accept: false, distanceMeters: 0, elevationDeltaMeters: 0 };
  }

  if (!prev) {
    return { accept: true, distanceMeters: 0, elevationDeltaMeters: 0 };
  }

  const dist = haversineMeters(prev.lat, prev.lng, next.lat, next.lng);
  const dtSec = Math.max(0.5, (next.timestamp - prev.timestamp) / 1000);
  const speedMps = dist / dtSec;

  // Reject impossible running speed jumps caused by multipath/tunnel glitches
  if (speedMps > 12) {
    return { accept: false, distanceMeters: 0, elevationDeltaMeters: 0 };
  }

  // Reject tiny stationary jitter
  const minMoveMeters = Math.max(2.5, Math.min(8, next.accuracy * 0.35));
  if (dist < minMoveMeters) {
    return { accept: false, distanceMeters: 0, elevationDeltaMeters: 0 };
  }

  // Smooth elevation gain: ignore sub-3m barometric/GPS altitude jitter
  let elevDelta = 0;
  if (
    typeof prev.altitude === 'number' &&
    typeof next.altitude === 'number' &&
    Number.isFinite(prev.altitude) &&
    Number.isFinite(next.altitude)
  ) {
    const rawClimb = next.altitude - prev.altitude;
    if (rawClimb >= 3 && rawClimb <= 40) {
      elevDelta = rawClimb;
    }
  }

  return { accept: true, distanceMeters: dist, elevationDeltaMeters: elevDelta };
}

/**
 * Hysteresis-based elevation gain filter (mirrors GPX parser behavior):
 * Accumulates sustained climbs across many small GPS altitude steps without
 * counting sub-threshold GPS altitude noise or impossible vertical spikes.
 */
export function computeElevationGainStep(
  refAltitude: number | null,
  nextAltitude: number | null,
  thresholdMeters = 3,
  maxJumpMeters = 40
): { gainMeters: number; nextRefAltitude: number | null } {
  if (typeof nextAltitude !== 'number' || !Number.isFinite(nextAltitude) || nextAltitude < -500 || nextAltitude > 9000) {
    return { gainMeters: 0, nextRefAltitude: refAltitude };
  }
  if (refAltitude === null) {
    return { gainMeters: 0, nextRefAltitude: nextAltitude };
  }
  const diff = nextAltitude - refAltitude;
  if (Math.abs(diff) > maxJumpMeters) {
    // Discard sudden GPS altitude teleport glitch without corrupting reference
    return { gainMeters: 0, nextRefAltitude: refAltitude };
  }
  if (diff >= thresholdMeters) {
    return { gainMeters: diff, nextRefAltitude: nextAltitude };
  }
  if (diff <= -thresholdMeters) {
    return { gainMeters: 0, nextRefAltitude: nextAltitude };
  }
  return { gainMeters: 0, nextRefAltitude: refAltitude };
}

/**
 * Computes Grade Adjusted Pace (GAP) in seconds/km from raw pace, distance (km), and elevation gain (m).
 */
export function computeLiveGapPaceSeconds(
  paceSeconds: number,
  distanceKm: number,
  elevationGainMeters: number
): number | undefined {
  if (!Number.isFinite(paceSeconds) || paceSeconds <= 0 || distanceKm <= 0 || elevationGainMeters <= 0) {
    return undefined;
  }
  const gradePercent = (elevationGainMeters / (distanceKm * 1000)) * 100;
  const factor = Math.min(0.45, 0.035 * Math.max(0, gradePercent));
  return Math.max(120, Math.round(paceSeconds * (1 - factor)));
}

/**
 * Rolling instant pace (seconds per km) computed over recent GPS samples.
 */
export function computeInstantPaceSeconds(
  samples: Array<{ timestamp: number; totalMeters: number }>,
  windowMs = 15000
): number {
  if (samples.length < 2) return 0;
  const latest = samples[samples.length - 1];
  const cutoff = latest.timestamp - windowMs;

  let base = samples[0];
  for (let i = samples.length - 2; i >= 0; i--) {
    base = samples[i];
    if (samples[i].timestamp <= cutoff) break;
  }

  const dMeters = latest.totalMeters - base.totalMeters;
  const dSeconds = (latest.timestamp - base.timestamp) / 1000;
  if (dMeters < 15 || dSeconds < 3) return 0;

  const paceSec = dSeconds / (dMeters / 1000);
  if (!Number.isFinite(paceSec) || paceSec < 120 || paceSec > 1800) return 0;
  return paceSec;
}

function encodeSignedNumber(num: number): string {
  let sgnNum = num << 1;
  if (num < 0) sgnNum = ~sgnNum;
  let encoded = '';
  while (sgnNum >= 0x20) {
    encoded += String.fromCharCode((0x20 | (sgnNum & 0x1f)) + 63);
    sgnNum >>= 5;
  }
  encoded += String.fromCharCode(sgnNum + 63);
  return encoded;
}

/**
 * Encodes an array of lat/lng points into a standard Google Encoded Polyline string,
 * compatible with decodePolylineToSvgPath and Strava summary_polyline.
 */
export function encodePolyline(
  points: Array<{ lat: number; lng: number }>,
  maxPoints = 350
): string | undefined {
  if (points.length < 2) return undefined;

  let sampled = points;
  if (points.length > maxPoints) {
    const step = (points.length - 1) / (maxPoints - 1);
    sampled = [];
    for (let i = 0; i < maxPoints; i++) {
      sampled.push(points[Math.round(i * step)]);
    }
  }

  let prevLat = 0;
  let prevLng = 0;
  let result = '';

  for (const pt of sampled) {
    const latE5 = Math.round(pt.lat * 1e5);
    const lngE5 = Math.round(pt.lng * 1e5);
    result += encodeSignedNumber(latE5 - prevLat);
    result += encodeSignedNumber(lngE5 - prevLng);
    prevLat = latE5;
    prevLng = lngE5;
  }

  return result || undefined;
}

export function formatClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatPaceDisplay(paceSeconds: number): string {
  if (!paceSeconds || !Number.isFinite(paceSeconds) || paceSeconds <= 0) {
    return "--'--\"";
  }
  const rounded = Math.round(paceSeconds);
  const mins = Math.floor(rounded / 60);
  const secs = rounded % 60;
  return `${mins}'${String(secs).padStart(2, '0')}"`;
}

export function formatKmDisplay(km: number): string {
  return (Number.isFinite(km) ? km : 0).toFixed(2).replace('.', ',');
}
