/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { haversineMeters } from './stravaImport';
import { speakMetricPtBr } from './audio';

export { haversineMeters };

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

export function formatPaceForVoice(paceSeconds: number): string {
  if (!Number.isFinite(paceSeconds) || paceSeconds <= 0) {
    return '0';
  }
  const rounded = Math.max(1, Math.round(paceSeconds));
  const mins = Math.floor(rounded / 60);
  const secs = rounded % 60;
  if (secs === 0) {
    return String(mins);
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function buildKmCompletedSpeech(
  km: number,
  partialSeconds: number,
  avgPaceSeconds: number
): string {
  const safePartial = Math.max(0, Math.round(Number.isFinite(partialSeconds) ? partialSeconds : 0));
  const minutos = Math.floor(safePartial / 60);
  const segundos = safePartial % 60;
  const paceFormatado = formatPaceForVoice(avgPaceSeconds);

  return `Quilômetro ${km} concluído. Tempo: ${minutos} minutos e ${segundos} segundos. Pace: ${paceFormatado} minutos por quilômetro.`;
}

export interface KmVoiceNotificationResult {
  notified: boolean;
  km: number;
  partialSeconds: number;
  avgPaceSeconds: number;
  message: string | null;
}

/**
 * Tracks completed kilometers during a live GPS run and triggers automatic
 * voice feedback every 1 km without ever interrupting the GPS update loop.
 */
export class KmVoiceFeedbackTracker {
  private ultimoKmNotificado = 0;
  private tempoUltimoKmSegundos = 0;

  reset(): void {
    this.ultimoKmNotificado = 0;
    this.tempoUltimoKmSegundos = 0;
  }

  getUltimoKmNotificado(): number {
    return this.ultimoKmNotificado;
  }

  checkAndNotify(
    distanciaAtualKm: number,
    tempoTotalSegundos: number
  ): KmVoiceNotificationResult {
    if (
      !Number.isFinite(distanciaAtualKm) ||
      distanciaAtualKm <= 0 ||
      !Number.isFinite(tempoTotalSegundos) ||
      tempoTotalSegundos < 0
    ) {
      return {
        notified: false,
        km: this.ultimoKmNotificado,
        partialSeconds: 0,
        avgPaceSeconds: 0,
        message: null,
      };
    }

    const kmConcluido = Math.floor(distanciaAtualKm);
    if (kmConcluido <= this.ultimoKmNotificado) {
      return {
        notified: false,
        km: this.ultimoKmNotificado,
        partialSeconds: 0,
        avgPaceSeconds: 0,
        message: null,
      };
    }

    const deltaKm = kmConcluido - this.ultimoKmNotificado;
    const elapsedSinceLastKm = Math.max(0, tempoTotalSegundos - this.tempoUltimoKmSegundos);
    const partialSeconds = Math.max(1, Math.round(elapsedSinceLastKm / deltaKm));
    const avgPaceSeconds =
      tempoTotalSegundos > 0 ? tempoTotalSegundos / distanciaAtualKm : partialSeconds;

    const message = buildKmCompletedSpeech(kmConcluido, partialSeconds, avgPaceSeconds);

    // Update milestone markers before invoking speech so audio errors cannot re-trigger loops
    this.ultimoKmNotificado = kmConcluido;
    this.tempoUltimoKmSegundos = tempoTotalSegundos;

    try {
      speakMetricPtBr(message);
    } catch {
      // Never break GPS tracking if speech synthesis fails or is unsupported
    }

    return {
      notified: true,
      km: kmConcluido,
      partialSeconds,
      avgPaceSeconds,
      message,
    };
  }
}

export function createKmVoiceFeedbackTracker(): KmVoiceFeedbackTracker {
  return new KmVoiceFeedbackTracker();
}

// ============================================================================
// ISOLATED LOCATION CAPTURE PROVIDER (Web Geolocation -> Native Plugin Ready)
// ============================================================================

export type LocationErrorCode =
  | 'unsupported'
  | 'permission_denied'
  | 'position_unavailable'
  | 'timeout'
  | 'unknown';

export interface LocationTrackingError {
  code: LocationErrorCode;
  message?: string;
}

export interface LocationWatchOptions {
  enableHighAccuracy?: boolean;
  maximumAge?: number;
  timeout?: number;
}

export interface LocationWatchHandlers {
  onLocation: (point: GpsPoint) => void;
  onError: (error: LocationTrackingError) => void;
}

/**
 * Provider-agnostic interface for live location capture.
 * Allows swapping the Web Geolocation API for a native background plugin
 * (e.g. @capacitor-community/background-geolocation) without rewriting UI components.
 */
export interface LocationTrackingProvider {
  readonly id: string;
  isSupported(): boolean;
  startWatching(handlers: LocationWatchHandlers, options?: LocationWatchOptions): void;
  stopWatching(): void;
}

export const HIGH_ACCURACY_GPS_OPTIONS: Readonly<Required<LocationWatchOptions>> = {
  enableHighAccuracy: true,
  maximumAge: 0,
  timeout: 15000,
};

export class WebGeolocationProvider implements LocationTrackingProvider {
  readonly id = 'web-geolocation';
  private watchId: number | null = null;

  isSupported(): boolean {
    return typeof navigator !== 'undefined' && Boolean(navigator.geolocation);
  }

  startWatching(handlers: LocationWatchHandlers, options?: LocationWatchOptions): void {
    if (!this.isSupported()) {
      handlers.onError({ code: 'unsupported' });
      return;
    }
    if (this.watchId !== null) return;

    const watchOptions: PositionOptions = {
      enableHighAccuracy: options?.enableHighAccuracy ?? HIGH_ACCURACY_GPS_OPTIONS.enableHighAccuracy,
      maximumAge: options?.maximumAge ?? HIGH_ACCURACY_GPS_OPTIONS.maximumAge,
      timeout: options?.timeout ?? HIGH_ACCURACY_GPS_OPTIONS.timeout,
    };

    try {
      this.watchId = navigator.geolocation.watchPosition(
        (position) => {
          const { latitude, longitude, altitude, accuracy } = position.coords;
          handlers.onLocation({
            lat: latitude,
            lng: longitude,
            altitude: typeof altitude === 'number' && Number.isFinite(altitude) ? altitude : null,
            accuracy: Number.isFinite(accuracy) ? accuracy : NaN,
            timestamp: position.timestamp || Date.now(),
          });
        },
        (err) => {
          if (err.code === err.PERMISSION_DENIED) {
            handlers.onError({ code: 'permission_denied', message: err.message });
          } else if (err.code === err.POSITION_UNAVAILABLE) {
            handlers.onError({ code: 'position_unavailable', message: err.message });
          } else if (err.code === err.TIMEOUT) {
            handlers.onError({ code: 'timeout', message: err.message });
          } else {
            handlers.onError({ code: 'unknown', message: err.message });
          }
        },
        watchOptions
      );
    } catch (err) {
      this.watchId = null;
      handlers.onError({
        code: 'unknown',
        message: err instanceof Error ? err.message : undefined,
      });
    }
  }

  stopWatching(): void {
    if (this.watchId === null) return;
    const idToClear = this.watchId;
    this.watchId = null;
    try {
      if (this.isSupported()) {
        navigator.geolocation.clearWatch(idToClear);
      }
    } catch {
      // Ignore geolocation clearWatch failures during teardown
    }
  }
}

export function createDefaultLocationProvider(): LocationTrackingProvider {
  return new WebGeolocationProvider();
}

// ============================================================================
// SAFE SCREEN WAKE LOCK MANAGER (PWA Screen Retention + Visibility Re-acquire)
// ============================================================================

export class ScreenWakeLockManager {
  private sentinel: WakeLockSentinel | null = null;
  private desiredActive = false;
  private visibilityBound = false;
  private onStateChange?: (active: boolean) => void;

  constructor(onStateChange?: (active: boolean) => void) {
    this.onStateChange = onStateChange;
  }

  isSupported(): boolean {
    return (
      typeof navigator !== 'undefined' &&
      'wakeLock' in navigator &&
      typeof navigator.wakeLock?.request === 'function'
    );
  }

  isActive(): boolean {
    return Boolean(this.sentinel && !this.sentinel.released);
  }

  private notify(active: boolean): void {
    try {
      this.onStateChange?.(active);
    } catch {
      // Never throw from UI state listeners
    }
  }

  private handleVisibilityChange = (): void => {
    if (
      typeof document !== 'undefined' &&
      document.visibilityState === 'visible' &&
      this.desiredActive &&
      !this.isActive()
    ) {
      void this.acquire();
    }
  };

  private bindVisibilityListener(): void {
    if (typeof document === 'undefined' || this.visibilityBound) return;
    document.addEventListener('visibilitychange', this.handleVisibilityChange);
    this.visibilityBound = true;
  }

  private unbindVisibilityListener(): void {
    if (typeof document === 'undefined' || !this.visibilityBound) return;
    document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    this.visibilityBound = false;
  }

  async acquire(): Promise<boolean> {
    this.desiredActive = true;
    this.bindVisibilityListener();

    if (!this.isSupported()) {
      this.notify(false);
      return false;
    }

    if (this.isActive()) {
      this.notify(true);
      return true;
    }

    try {
      const sentinel = await navigator.wakeLock.request('screen');
      // Guard against release() being called while request() was still resolving
      if (!this.desiredActive) {
        try {
          await sentinel.release();
        } catch {
          // Ignore release error on stale sentinel
        }
        this.sentinel = null;
        this.notify(false);
        return false;
      }

      this.sentinel = sentinel;
      this.notify(true);

      sentinel.addEventListener('release', () => {
        if (this.sentinel === sentinel) {
          this.sentinel = null;
        }
        this.notify(false);
      });

      return true;
    } catch {
      // Gracefully handle Low Power Mode / Battery Saver or permission rejections
      this.sentinel = null;
      this.notify(false);
      return false;
    }
  }

  async release(): Promise<void> {
    this.desiredActive = false;
    this.unbindVisibilityListener();

    const current = this.sentinel;
    this.sentinel = null;
    if (current) {
      try {
        await current.release();
      } catch {
        // Ignore release errors when already released by the OS
      }
    }
    this.notify(false);
  }

  dispose(): void {
    void this.release();
  }
}

export function createScreenWakeLockManager(
  onStateChange?: (active: boolean) => void
): ScreenWakeLockManager {
  return new ScreenWakeLockManager(onStateChange);
}

// ============================================================================
// GEOLOCATED SPONSOR PROXIMITY FILTERING (Haversine + Route Bounding Box)
// ============================================================================

export interface GeoSponsorPin {
  id: number;
  sponsorKey?: string;
  nome: string;
  categoria?: string;
  logoUrl: string | null;
  ctaUrl?: string | null;
  lat: number;
  lng: number;
  raioMetros?: number;
  tituloOferta?: string;
  descricaoOferta?: string;
  linkAcao?: string | null;
  ativo: boolean;
}

export interface NearbyGeoSponsor extends GeoSponsorPin {
  closestDistanceMeters: number;
}

export interface RouteBoundingBox {
  minLat: number;
  maxLat: number;
  minLng: number;
  maxLng: number;
}

export function computeRouteBoundingBox(
  coords: Array<[number, number]>
): RouteBoundingBox | null {
  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLng = Infinity;
  let maxLng = -Infinity;
  let validCount = 0;

  for (const pt of coords) {
    if (!Array.isArray(pt) || pt.length !== 2) continue;
    const [lat, lng] = pt;
    if (
      !Number.isFinite(lat) ||
      !Number.isFinite(lng) ||
      lat < -90 ||
      lat > 90 ||
      lng < -180 ||
      lng > 180
    ) {
      continue;
    }
    validCount += 1;
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
    if (lng < minLng) minLng = lng;
    if (lng > maxLng) maxLng = lng;
  }

  if (validCount < 2) return null;
  return { minLat, maxLat, minLng, maxLng };
}

/**
 * Builds a padded geographic bounding box for `/api/sponsors/nearby`,
 * guaranteed to stay within global bounds and <= 1.98° span (respecting the API's 2° max).
 */
export function buildNearbyQueryBoundingBox(
  coords: Array<[number, number]>,
  paddingDegrees = 0.015
): RouteBoundingBox | null {
  const raw = computeRouteBoundingBox(coords);
  if (!raw) return null;

  const safePad = Number.isFinite(paddingDegrees) && paddingDegrees >= 0 ? paddingDegrees : 0.015;
  let minLat = Math.max(-90, raw.minLat - safePad);
  let maxLat = Math.min(90, raw.maxLat + safePad);
  let minLng = Math.max(-180, raw.minLng - safePad);
  let maxLng = Math.min(180, raw.maxLng + safePad);

  const maxSpan = 1.98;
  if (maxLat - minLat > maxSpan) {
    const midLat = (minLat + maxLat) / 2;
    minLat = Math.max(-90, midLat - maxSpan / 2);
    maxLat = Math.min(90, midLat + maxSpan / 2);
  }
  if (maxLng - minLng > maxSpan) {
    const midLng = (minLng + maxLng) / 2;
    minLng = Math.max(-180, midLng - maxSpan / 2);
    maxLng = Math.min(180, midLng + maxSpan / 2);
  }

  return { minLat, maxLat, minLng, maxLng };
}

/**
 * Filters active geolocated sponsors whose (lat, lng) lies within `raioMetros`
 * (or `defaultRadiusMeters` when not specified) of any point along the recorded route using Haversine.
 */
export function filterSponsorsNearRoute(
  sponsors: GeoSponsorPin[],
  routeCoords: Array<[number, number]>,
  defaultRadiusMeters = 1500
): NearbyGeoSponsor[] {
  if (!Array.isArray(sponsors) || sponsors.length === 0 || !Array.isArray(routeCoords) || routeCoords.length < 2) {
    return [];
  }

  const bbox = computeRouteBoundingBox(routeCoords);
  if (!bbox) return [];

  // Downsample ultra-dense polylines while keeping start/end for fast O(N) checks
  const maxSamplePoints = 220;
  let sampledRoute = routeCoords;
  if (routeCoords.length > maxSamplePoints) {
    const step = (routeCoords.length - 1) / (maxSamplePoints - 1);
    sampledRoute = [];
    for (let i = 0; i < maxSamplePoints; i++) {
      sampledRoute.push(routeCoords[Math.round(i * step)]);
    }
  }

  const midLatRad = (((bbox.minLat + bbox.maxLat) / 2) * Math.PI) / 180;
  const cosMidLat = Math.max(0.15, Math.cos(midLatRad));
  const matched: NearbyGeoSponsor[] = [];

  for (const sponsor of sponsors) {
    if (!sponsor || !sponsor.ativo) continue;
    if (
      !Number.isFinite(sponsor.lat) ||
      !Number.isFinite(sponsor.lng) ||
      sponsor.lat < -90 ||
      sponsor.lat > 90 ||
      sponsor.lng < -180 ||
      sponsor.lng > 180
    ) {
      continue;
    }

    const radius = Math.max(
      50,
      Math.min(50000, Number(sponsor.raioMetros) || defaultRadiusMeters)
    );

    // Fast bounding-box rejection before exact Haversine loop
    const latMargin = radius / 111320 + 0.0005;
    const lngMargin = radius / (111320 * cosMidLat) + 0.0005;
    if (
      sponsor.lat < bbox.minLat - latMargin ||
      sponsor.lat > bbox.maxLat + latMargin ||
      sponsor.lng < bbox.minLng - lngMargin ||
      sponsor.lng > bbox.maxLng + lngMargin
    ) {
      continue;
    }

    let minDist = Infinity;
    for (const [ptLat, ptLng] of sampledRoute) {
      const dist = haversineMeters(sponsor.lat, sponsor.lng, ptLat, ptLng);
      if (dist < minDist) {
        minDist = dist;
        if (minDist <= 10) break;
      }
    }

    if (minDist <= radius) {
      matched.push({
        ...sponsor,
        closestDistanceMeters: Math.round(minDist),
      });
    }
  }

  matched.sort((a, b) => a.closestDistanceMeters - b.closestDistanceMeters);
  return matched;
}
