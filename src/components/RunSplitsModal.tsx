/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { X, Clock, Mountain, Heart, Footprints, Share2, Edit3, TrendingUp, ExternalLink, Zap, Activity, MapPin } from 'lucide-react';
import { Run } from '../App';
import { RunPhoto } from '../utils/photoStore';
import { computeHeartRateZones, computePaceZones, getHrZoneIndexForBpm } from '../utils/runZones';
import { decodePolylineCoords } from '../utils/feed';
import { buildNearbyQueryBoundingBox, type GeoSponsorPin } from '../utils/gpsTracker';
import RunRouteSponsorMap from './RunRouteSponsorMap';

type DevicePlatform = 'ios' | 'android' | 'web';

function detectDevicePlatform(): DevicePlatform {
  if (typeof navigator === 'undefined') return 'web';
  const ua = navigator.userAgent || '';
  const navPlatform = (navigator as Navigator & { platform?: string }).platform || '';
  const maxTouchPoints = typeof navigator.maxTouchPoints === 'number' ? navigator.maxTouchPoints : 0;

  const isIos =
    /iPad|iPhone|iPod/i.test(ua) ||
    (navPlatform === 'MacIntel' && maxTouchPoints > 1);
  if (isIos) return 'ios';
  if (/Android/i.test(ua)) return 'android';
  return 'web';
}

function isValidGpsCoord(point: unknown): point is [number, number] {
  if (!Array.isArray(point) || point.length !== 2) return false;
  const [lat, lng] = point;
  return (
    typeof lat === 'number' &&
    typeof lng === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180 &&
    !(lat === 0 && lng === 0)
  );
}

function formatCoord(point: [number, number]): string {
  return `${point[0].toFixed(6)},${point[1].toFixed(6)}`;
}

function sampleWaypoints(coords: Array<[number, number]>, maxIntermediate = 8): Array<[number, number]> {
  if (coords.length <= 2) return [];
  const inner = coords.slice(1, -1);
  if (inner.length <= maxIntermediate) return inner;
  const sampled: Array<[number, number]> = [];
  const step = (inner.length - 1) / (maxIntermediate - 1);
  for (let i = 0; i < maxIntermediate; i++) {
    sampled.push(inner[Math.round(i * step)]);
  }
  return sampled;
}

function buildNativeRouteMapLink(
  coords: Array<[number, number]>,
  platform: DevicePlatform
): { url: string; label: string; isNativeScheme: boolean } | null {
  const validCoords = coords.filter(isValidGpsCoord);
  if (validCoords.length < 2) return null;

  const origin = formatCoord(validCoords[0]);
  const destination = formatCoord(validCoords[validCoords.length - 1]);
  const waypoints = sampleWaypoints(validCoords, platform === 'ios' ? 4 : 8);

  if (platform === 'ios') {
    const daddrStops = [...waypoints.map(formatCoord), destination].join('+to:');
    const url = `https://maps.apple.com/?saddr=${encodeURIComponent(origin)}&daddr=${daddrStops}&dirflg=w`;
    return {
      url,
      label: 'Abrir percurso no Apple Maps',
      isNativeScheme: true,
    };
  }

  const googleParams = new URLSearchParams({
    api: '1',
    origin,
    destination,
    travelmode: 'walking',
  });
  if (waypoints.length > 0) {
    googleParams.set('waypoints', waypoints.map(formatCoord).join('|'));
  }

  if (platform === 'android') {
    return {
      url: `https://www.google.com/maps/dir/?${googleParams.toString()}`,
      label: 'Abrir percurso no Google Maps',
      isNativeScheme: true,
    };
  }

  return {
    url: `https://www.google.com/maps/dir/?${googleParams.toString()}`,
    label: 'Ver percurso no Google Maps',
    isNativeScheme: false,
  };
}

function isSafeStravaUrl(url?: string): boolean {
  return typeof url === 'string' && /^https:\/\/www\.strava\.com\/activities\/\d+$/.test(url);
}

interface RunSplitsModalProps {
  run: Run | null;
  shoeLabel?: string;
  gapPaceSec?: number;
  maxHrRef?: number;
  photos?: RunPhoto[];
  onOpenPhoto?: (index: number) => void;
  onShare: (run: Run) => void;
  onEdit: (run: Run) => void;
  onGenerateWorkoutPlan?: (run: Run, focusMode: 'trail' | 'run') => void;
  onClose: () => void;
}

interface KmSplit {
  label: string;
  distanceKm: number;
  splitSeconds: number;
  paceSeconds: number;
  elapsedSeconds: number;
}

function computeGapPace(paceSec: number, distanceKm: number, elevationGain?: number): number | undefined {
  if (!elevationGain || elevationGain <= 0 || distanceKm <= 0 || paceSec <= 0) return undefined;
  const gradePercent = (elevationGain / (distanceKm * 1000)) * 100;
  const factor = Math.min(0.45, 0.035 * Math.max(0, gradePercent));
  return Math.max(120, Math.round(paceSec * (1 - factor)));
}

function formatTime(secs: number): string {
  const r = Math.round(secs);
  const h = Math.floor(r / 3600);
  const m = Math.floor((r % 3600) / 60);
  const s = r % 60;
  if (h > 0) return `${h}:${m < 10 ? '0' : ''}${m}:${s < 10 ? '0' : ''}${s}`;
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

function formatPace(secs: number): string {
  if (!secs || isNaN(secs)) return '-';
  const r = Math.round(secs);
  const m = Math.floor(r / 60);
  const s = r % 60;
  return `${m}:${s < 10 ? '0' : ''}${s} min/km`;
}

export default function RunSplitsModal({
  run,
  shoeLabel,
  gapPaceSec,
  maxHrRef = 185,
  photos,
  onOpenPhoto,
  onShare,
  onEdit,
  onGenerateWorkoutPlan,
  onClose,
}: RunSplitsModalProps) {
  const { t } = useTranslation();
  const kmSplits = useMemo<KmSplit[]>(() => {
    if (!run || run.distance <= 0 || run.timeSeconds <= 0) return [];

    // Build chronological segments if warmup/laps/cooldown exist
    const hasSegments = Boolean((run.laps && run.laps.length > 0) || run.warmup || run.cooldown);
    if (hasSegments) {
      const segs: { distanceKm: number; timeSeconds: number }[] = [];
      if (run.warmup) segs.push(run.warmup);
      if (run.laps && run.laps.length > 0) {
        run.laps.forEach(l => segs.push({ distanceKm: l.distanceKm, timeSeconds: l.timeSeconds }));
      }
      if (run.cooldown) segs.push(run.cooldown);

      // Aggregate segments into 1 km buckets (proportional slicing across segment boundaries)
      const splits: KmSplit[] = [];
      let kmIndex = 1;
      let bucketDist = 0;
      let bucketTime = 0;
      let elapsed = 0;

      for (const seg of segs) {
        let remDist = seg.distanceKm;
        const segPace = seg.timeSeconds / seg.distanceKm;
        while (remDist > 1e-6) {
          const needed = 1 - bucketDist;
          const take = Math.min(remDist, needed);
          bucketDist += take;
          bucketTime += take * segPace;
          remDist -= take;

          if (bucketDist >= 1 - 1e-6) {
            elapsed += bucketTime;
            splits.push({
              label: `km ${kmIndex}`,
              distanceKm: 1,
              splitSeconds: bucketTime,
              paceSeconds: bucketTime,
              elapsedSeconds: elapsed,
            });
            kmIndex++;
            bucketDist = 0;
            bucketTime = 0;
          }
        }
      }

      if (bucketDist > 0.02) {
        elapsed += bucketTime;
        splits.push({
          label: `km ${kmIndex} (${Math.round(bucketDist * 1000)}m)`,
          distanceKm: bucketDist,
          splitSeconds: bucketTime,
          paceSeconds: bucketTime / bucketDist,
          elapsedSeconds: elapsed,
        });
      }
      return splits;
    }

    // Continuous run: even km-by-km split table
    const splits: KmSplit[] = [];
    const fullKms = Math.floor(run.distance);
    const remainder = run.distance - fullKms;
    const avgPace = run.timeSeconds / run.distance;
    let elapsed = 0;

    for (let i = 1; i <= fullKms; i++) {
      elapsed += avgPace;
      splits.push({
        label: `km ${i}`,
        distanceKm: 1,
        splitSeconds: avgPace,
        paceSeconds: avgPace,
        elapsedSeconds: elapsed,
      });
    }
    if (remainder > 0.02) {
      const remTime = remainder * avgPace;
      elapsed += remTime;
      splits.push({
        label: `km ${fullKms + 1} (${Math.round(remainder * 1000)}m)`,
        distanceKm: remainder,
        splitSeconds: remTime,
        paceSeconds: avgPace,
        elapsedSeconds: elapsed,
      });
    }
    return splits;
  }, [run]);

  const validRouteCoords = useMemo<Array<[number, number]>>(() => {
    if (!run?.summaryPolyline) return [];
    try {
      const decoded = decodePolylineCoords(run.summaryPolyline);
      if (!Array.isArray(decoded)) return [];
      const filtered = decoded.filter(isValidGpsCoord);
      return filtered.length >= 2 ? filtered : [];
    } catch {
      return [];
    }
  }, [run?.summaryPolyline]);

  const nativeMapLink = useMemo(() => {
    if (validRouteCoords.length < 2) return null;
    try {
      return buildNativeRouteMapLink(validRouteCoords, detectDevicePlatform());
    } catch {
      return null;
    }
  }, [validRouteCoords]);

  const [nearbySponsorPins, setNearbySponsorPins] = useState<GeoSponsorPin[]>([]);

  // Asynchronous non-blocking fetch for nearby sponsors with 6-second AbortController timeout
  // (tolerates Cloud SQL cold starts / network failures by silently omitting pins)
  useEffect(() => {
    const queryBbox = buildNearbyQueryBoundingBox(validRouteCoords, 0.015);
    if (!queryBbox) {
      setNearbySponsorPins([]);
      return;
    }

    let cancelled = false;
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => {
      controller.abort();
    }, 6000);

    const params = new URLSearchParams({
      minLat: queryBbox.minLat.toFixed(6),
      maxLat: queryBbox.maxLat.toFixed(6),
      minLng: queryBbox.minLng.toFixed(6),
      maxLng: queryBbox.maxLng.toFixed(6),
    });

    void (async () => {
      try {
        const res = await fetch(`/api/sponsors/nearby?${params.toString()}`, {
          method: 'GET',
          signal: controller.signal,
          headers: { Accept: 'application/json' },
        });
        if (!res.ok) return;
        const data = (await res.json()) as { ok?: boolean; sponsors?: GeoSponsorPin[] };
        if (!cancelled && Array.isArray(data?.sponsors)) {
          setNearbySponsorPins(data.sponsors);
        }
      } catch {
        // Silent resilience: omit sponsor pins if Cloud SQL times out (>6s) or fails
        if (!cancelled) {
          setNearbySponsorPins([]);
        }
      } finally {
        window.clearTimeout(timeoutId);
      }
    })();

    return () => {
      cancelled = true;
      window.clearTimeout(timeoutId);
      controller.abort();
    };
  }, [validRouteCoords]);

  if (!run) return null;

  const brDate = run.date.split('-').reverse().join('/');
  const fastestSplitPace = kmSplits.length > 0 ? Math.min(...kmSplits.map(s => s.paceSeconds)) : run.paceSeconds;
  const slowestSplitPace = kmSplits.length > 0 ? Math.max(...kmSplits.map(s => s.paceSeconds)) : run.paceSeconds;
  const paceRange = Math.max(10, slowestSplitPace - fastestSplitPace);

  const hasElevation = typeof run.elevationGain === 'number' && run.elevationGain > 0;
  const isTrailActivity = run.type === 'Trail' || (hasElevation && (run.elevationGain as number) >= 40);
  const effectiveGapPaceSec =
    gapPaceSec ||
    run.gapPaceSeconds ||
    (hasElevation ? computeGapPace(run.paceSeconds, run.distance, run.elevationGain) : undefined);
  const elevationPerKm =
    hasElevation && run.distance > 0 ? (run.elevationGain as number) / run.distance : 0;
  const naismithEquivalentKm = hasElevation
    ? run.distance + (run.elevationGain as number) / 100
    : undefined;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={e => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-white w-full max-w-md rounded-t-3xl sm:rounded-3xl border border-slate-200 shadow-2xl p-6 space-y-4 animate-in fade-in slide-in-from-bottom-4 max-h-[90vh] overflow-y-auto">
        <div className="flex items-start justify-between gap-2">
          <div>
            <span
              className={`text-[10px] font-extrabold uppercase tracking-wider inline-flex items-center gap-1 ${
                run.type === 'Trail' ? 'text-emerald-700' : 'text-blue-600'
              }`}
            >
              {run.type === 'Trail' && <Mountain className="w-3 h-3" />}
              {t('splits.subtitle')} • {t(`workoutTypes.${run.type}`, { defaultValue: run.type })}
            </span>
            <h2 className="text-lg font-black text-slate-900 leading-tight">
              {run.distance.toFixed(2).replace('.', ',')} km {t('splits.inTime')} {formatTime(run.timeSeconds)}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {brDate}
              {run.startTime ? ` ${t('splits.at')} ${run.startTime}` : ''}
              {shoeLabel ? ` • ${shoeLabel}` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-xl"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Summary Metrics */}
        <div className="grid grid-cols-2 gap-2.5">
          <div className="bg-blue-50/70 border border-blue-100 rounded-2xl p-3">
            <div className="flex items-center space-x-1 text-[10px] font-bold text-blue-700 uppercase">
              <Clock className="w-3 h-3" />
              <span>{t('splits.avgPace')}</span>
            </div>
            <div className="text-base font-black text-slate-900 mt-0.5">{formatPace(run.paceSeconds)}</div>
            {naismithEquivalentKm !== undefined && (
              <div className="text-[10px] text-emerald-700 font-semibold mt-0.5">
                Eq. Naismith: {naismithEquivalentKm.toFixed(1).replace('.', ',')} km
              </div>
            )}
          </div>

          {hasElevation && effectiveGapPaceSec ? (
            <div
              className={`rounded-2xl p-3 border ${
                run.type === 'Trail'
                  ? 'bg-emerald-50/80 border-emerald-200'
                  : 'bg-indigo-50/80 border-indigo-100'
              }`}
            >
              <div
                className={`flex items-center space-x-1 text-[10px] font-bold uppercase ${
                  run.type === 'Trail' ? 'text-emerald-800' : 'text-indigo-700'
                }`}
              >
                <TrendingUp className="w-3 h-3" />
                <span>{t('splits.gapTitle')}</span>
              </div>
              <div
                className={`text-base font-black mt-0.5 ${
                  run.type === 'Trail' ? 'text-emerald-950' : 'text-indigo-900'
                }`}
              >
                {formatPace(effectiveGapPaceSec)}
              </div>
              <div
                className={`text-[10px] font-semibold ${
                  run.type === 'Trail' ? 'text-emerald-700' : 'text-indigo-600'
                }`}
              >
                +{run.elevationGain}m D+ ({Math.round(elevationPerKm)} m/km)
              </div>
            </div>
          ) : (
            <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3">
              <div className="flex items-center space-x-1 text-[10px] font-bold text-slate-500 uppercase">
                <Heart className="w-3 h-3" />
                <span>{t('splits.hrTitle')}</span>
              </div>
              <div className="text-base font-black text-slate-900 mt-0.5">
                {run.avgHr ? `${run.avgHr} bpm` : '—'}
              </div>
              {run.maxHr && (
                <div className="text-[10px] text-rose-600 font-semibold">{t('splits.maxHr', { hr: run.maxHr })}</div>
              )}
            </div>
          )}
        </div>

        {(run.elevationGain !== undefined && run.elevationGain > 0 && run.avgHr) ||
        run.avgCadence !== undefined ||
        run.avgWatts !== undefined ? (
          <div className="flex flex-wrap gap-2 text-[11px]">
            {run.elevationGain !== undefined && run.elevationGain > 0 && run.avgHr && (
              <span className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-full bg-rose-50 text-rose-700 border border-rose-100 font-bold">
                <Heart className="w-3 h-3" />
                <span>FC {run.avgHr}{run.maxHr ? ` / ${run.maxHr}` : ''} bpm</span>
              </span>
            )}
            {run.elevationGain !== undefined && run.elevationGain > 0 && run.avgHr && (
              <span className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-100 font-bold">
                <Mountain className="w-3 h-3" />
                <span>D+ {run.elevationGain} m</span>
              </span>
            )}
            {run.avgCadence !== undefined && (
              <span className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-full bg-cyan-50 text-cyan-800 border border-cyan-100 font-bold">
                <Footprints className="w-3 h-3" />
                <span>
                  {run.avgCadence} spm{run.maxCadence ? ` (máx ${run.maxCadence})` : ''}
                </span>
              </span>
            )}
            {run.avgWatts !== undefined && (
              <span className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-full bg-violet-50 text-violet-800 border border-violet-100 font-bold">
                <Zap className="w-3 h-3" />
                <span>{run.avgWatts} W</span>
              </span>
            )}
          </div>
        ) : null}

        {/* Interactive Street Route Map with Haversine-filtered Sponsor Pins */}
        {validRouteCoords.length >= 2 && (
          <div className="space-y-2">
            <RunRouteSponsorMap
              routeCoords={validRouteCoords}
              sponsors={nearbySponsorPins}
              isTrail={isTrailActivity}
              runLabel={`${run.distance.toFixed(2).replace('.', ',')} km`}
            />
            {nativeMapLink && (
              <a
                href={nativeMapLink.url}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full bg-sky-50 hover:bg-sky-100 text-sky-900 border border-sky-200 py-2.5 px-3 rounded-xl font-bold text-xs inline-flex items-center justify-center gap-2 transition-colors"
              >
                <MapPin className="w-4 h-4 text-sky-600 shrink-0" />
                <span>{nativeMapLink.label}</span>
                <ExternalLink className="w-3.5 h-3.5 text-sky-500 shrink-0" />
              </a>
            )}
          </div>
        )}

        {/* Continuous Per-km Pace Curve Chart */}
        {kmSplits.length >= 2 && (() => {
          const chartW = 340;
          const chartH = 92;
          const padL = 34;
          const padR = 10;
          const padT = 12;
          const padB = 18;
          const plotW = chartW - padL - padR;
          const plotH = chartH - padT - padB;
          const minP = Math.max(120, fastestSplitPace - 6);
          const maxP = Math.max(minP + 16, slowestSplitPace + 6);
          // Inverted Y axis so faster pace (lower seconds/km) appears higher
          const toX = (i: number) =>
            padL + (kmSplits.length === 1 ? plotW / 2 : (i / (kmSplits.length - 1)) * plotW);
          const toY = (paceSec: number) =>
            padT + ((paceSec - minP) / (maxP - minP)) * plotH;

          const linePts = kmSplits.map((s, i) => `${toX(i).toFixed(1)},${toY(s.paceSeconds).toFixed(1)}`).join(' ');
          const areaPath =
            `M ${toX(0).toFixed(1)},${(padT + plotH).toFixed(1)} ` +
            kmSplits.map((s, i) => `L ${toX(i).toFixed(1)},${toY(s.paceSeconds).toFixed(1)}`).join(' ') +
            ` L ${toX(kmSplits.length - 1).toFixed(1)},${(padT + plotH).toFixed(1)} Z`;
          const avgY = toY(run.paceSeconds);
          const fastIdx = kmSplits.reduce(
            (best, s, i) => (s.paceSeconds < kmSplits[best].paceSeconds ? i : best),
            0
          );

          return (
            <div className="bg-slate-50/90 border border-slate-200/80 rounded-2xl p-3 space-y-1.5">
              <div className="flex items-center justify-between text-[10px]">
                <span className="font-extrabold uppercase tracking-wider text-slate-600 inline-flex items-center gap-1">
                  <Activity className="w-3 h-3 text-blue-600" />
                  Curva de Ritmo (km a km)
                </span>
                <span className="font-semibold text-emerald-700">
                  Melhor: {formatTime(fastestSplitPace)}/km
                </span>
              </div>
              <svg viewBox={`0 0 ${chartW} ${chartH}`} className="w-full h-24 overflow-visible" role="img" aria-label="Curva de ritmo por quilômetro">
                <defs>
                  <linearGradient id="splitsPaceFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#2563eb" stopOpacity="0.28" />
                    <stop offset="100%" stopColor="#2563eb" stopOpacity="0.02" />
                  </linearGradient>
                </defs>
                {/* Y-axis labels (faster at top) */}
                <text x={padL - 5} y={padT + 4} textAnchor="end" className="fill-slate-400 text-[8.5px] font-bold">
                  {formatTime(minP)}
                </text>
                <text x={padL - 5} y={padT + plotH + 2} textAnchor="end" className="fill-slate-400 text-[8.5px] font-bold">
                  {formatTime(maxP)}
                </text>
                {/* Average pace dashed line */}
                {avgY >= padT && avgY <= padT + plotH && (
                  <line
                    x1={padL}
                    x2={chartW - padR}
                    y1={avgY}
                    y2={avgY}
                    stroke="#94a3b8"
                    strokeWidth="1"
                    strokeDasharray="3 3"
                  />
                )}
                <path d={areaPath} fill="url(#splitsPaceFill)" />
                <polyline
                  points={linePts}
                  fill="none"
                  stroke="#2563eb"
                  strokeWidth="2.2"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
                {kmSplits.map((s, i) => (
                  <circle
                    key={s.label}
                    cx={toX(i)}
                    cy={toY(s.paceSeconds)}
                    r={i === fastIdx ? 3.5 : 2.3}
                    fill={i === fastIdx ? '#10b981' : '#ffffff'}
                    stroke={i === fastIdx ? '#059669' : '#2563eb'}
                    strokeWidth="1.6"
                  />
                ))}
                {/* First, middle, and last km markers */}
                <text x={toX(0)} y={chartH - 3} textAnchor="start" className="fill-slate-400 text-[8.5px] font-bold">
                  km 1
                </text>
                <text x={toX(kmSplits.length - 1)} y={chartH - 3} textAnchor="end" className="fill-slate-400 text-[8.5px] font-bold">
                  {kmSplits[kmSplits.length - 1].label.split(' ')[0]} {kmSplits[kmSplits.length - 1].label.split(' ')[1]}
                </text>
              </svg>
            </div>
          );
        })()}

        {/* Heart Rate & Pace Zones Reference */}
        {(() => {
          const effectiveMaxHr = Math.max(maxHrRef, run.maxHr || 0);
          const hrZones = computeHeartRateZones(effectiveMaxHr);
          const activeHrIdx = run.avgHr ? getHrZoneIndexForBpm(run.avgHr, effectiveMaxHr) : -1;
          const paceZones = computePaceZones(run.paceSeconds);
          const hrColors = [
            'bg-slate-100 text-slate-600 border-slate-200',
            'bg-emerald-50 text-emerald-700 border-emerald-200',
            'bg-blue-50 text-blue-700 border-blue-200',
            'bg-amber-50 text-amber-800 border-amber-200',
            'bg-rose-50 text-rose-700 border-rose-200',
          ];
          const paceColors = [
            'bg-emerald-50 text-emerald-700 border-emerald-200',
            'bg-blue-50 text-blue-700 border-blue-200',
            'bg-amber-50 text-amber-800 border-amber-200',
            'bg-rose-50 text-rose-700 border-rose-200',
          ];
          return (
            <div className="space-y-2.5 bg-slate-50/70 border border-slate-200/80 rounded-2xl p-3">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[10px]">
                  <span className="font-extrabold uppercase tracking-wider text-rose-600 inline-flex items-center gap-1">
                    <Heart className="w-3 h-3" />
                    Zonas de FC (máx. {effectiveMaxHr} bpm)
                  </span>
                  {activeHrIdx >= 0 && (
                    <span className="font-bold text-slate-700">
                      Média em {hrZones[activeHrIdx].zone}
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-5 gap-1 text-center">
                  {hrZones.map((z, idx) => (
                    <div
                      key={z.zone}
                      className={`rounded-xl px-1 py-1.5 border ${hrColors[idx]} ${
                        idx === activeHrIdx ? 'ring-2 ring-rose-500/60 shadow-xs' : 'opacity-90'
                      }`}
                    >
                      <span className="text-[10px] font-black block leading-tight">{z.zone}</span>
                      <span className="text-[8.5px] font-bold block leading-tight">{z.minBpm}–{z.maxBpm}</span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5 pt-2 border-t border-slate-200/70">
                <span className="text-[10px] font-extrabold uppercase tracking-wider text-blue-600 inline-flex items-center gap-1">
                  <Zap className="w-3 h-3" />
                  Zonas de Pace (base {formatTime(run.paceSeconds)}/km)
                </span>
                <div className="grid grid-cols-4 gap-1 text-center">
                  {paceZones.map((pz, idx) => (
                    <div key={pz.zone} className={`rounded-xl px-1 py-1.5 border ${paceColors[idx]}`}>
                      <span className="text-[9.5px] font-black block leading-tight">{pz.zone}</span>
                      <span className="text-[8.5px] font-semibold block truncate opacity-80">{pz.label}</span>
                      <span className="text-[8.5px] font-bold block leading-tight mt-0.5">{pz.rangeFormatted}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          );
        })()}

        {/* Km-by-km Splits Table */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
              {t('splits.splitsTitle')}
            </h3>
            {!(run.laps && run.laps.length > 0) && !run.warmup && !run.cooldown && (
              <span className="text-[10px] font-semibold text-slate-400">{t('splits.avgEstimate')}</span>
            )}
          </div>

          <div className="border border-slate-200 rounded-2xl overflow-hidden">
            <div className="grid grid-cols-12 bg-slate-50 px-3 py-2 text-[10px] font-extrabold uppercase text-slate-500 border-b border-slate-200">
              <span className="col-span-4">{t('splits.colSplit')}</span>
              <span className="col-span-3 text-right">
                {isTrailActivity && effectiveGapPaceSec ? 'Pace / GAP' : t('splits.colPace')}
              </span>
              <span className="col-span-2 text-right">
                {isTrailActivity && hasElevation ? 'D+' : t('splits.colSegment')}
              </span>
              <span className="col-span-3 text-right">{t('splits.colCumul')}</span>
            </div>
            <div className="divide-y divide-slate-100 max-h-56 overflow-y-auto">
              {kmSplits.map(split => {
                // Bar length: faster split = fuller bar
                const barPct =
                  slowestSplitPace === fastestSplitPace
                    ? 75
                    : Math.round(35 + ((slowestSplitPace - split.paceSeconds) / paceRange) * 65);
                const splitEleGain = hasElevation ? Math.round(elevationPerKm * split.distanceKm) : 0;
                const splitGapSec =
                  isTrailActivity && splitEleGain > 0
                    ? computeGapPace(split.paceSeconds, split.distanceKm, splitEleGain)
                    : undefined;
                return (
                  <div key={split.label} className="px-3 py-2 space-y-1">
                    <div className="grid grid-cols-12 items-center text-xs">
                      <span className="col-span-4 font-bold text-slate-800">{split.label}</span>
                      <div className="col-span-3 text-right">
                        <span className="font-extrabold text-blue-700 block leading-tight">
                          {formatTime(split.paceSeconds)}
                        </span>
                        {splitGapSec && (
                          <span className="text-[9.5px] font-bold text-emerald-700 block leading-tight">
                            GAP {formatTime(splitGapSec)}
                          </span>
                        )}
                      </div>
                      <span
                        className={`col-span-2 text-right font-medium ${
                          isTrailActivity && splitEleGain > 0 ? 'text-emerald-700 font-bold text-[11px]' : 'text-slate-500'
                        }`}
                      >
                        {isTrailActivity && splitEleGain > 0
                          ? `+${splitEleGain}m`
                          : formatTime(split.splitSeconds)}
                      </span>
                      <span className="col-span-3 text-right font-semibold text-slate-700">
                        {formatTime(split.elapsedSeconds)}
                      </span>
                    </div>
                    <div className="w-full h-1 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full ${
                          run.type === 'Trail'
                            ? 'bg-gradient-to-r from-emerald-500 to-teal-500'
                            : 'bg-gradient-to-r from-blue-500 to-emerald-500'
                        }`}
                        style={{ width: `${barPct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Original Laps breakdown if present */}
        {run.laps && run.laps.length > 0 && (
          <div className="bg-slate-50 rounded-2xl p-3 border border-slate-200 space-y-1.5">
            <span className="text-[11px] font-extrabold text-slate-700 block">
              {t('splits.lapsTitle', { count: run.laps.length })}
            </span>
            <div className="flex flex-wrap gap-1.5">
              {run.warmup && (
                <span className="bg-blue-50 border border-blue-200 px-2 py-0.5 rounded-lg text-[10px] font-semibold text-blue-800">
                  {t('splits.warmupShort')}: {run.warmup.distanceKm >= 1 ? `${run.warmup.distanceKm.toFixed(1)}km` : `${Math.round(run.warmup.distanceKm * 1000)}m`} ({formatTime(run.warmup.timeSeconds)})
                </span>
              )}
              {run.laps.map((lap, idx) => (
                <span key={idx} className="bg-white border border-slate-200 px-2 py-0.5 rounded-lg text-[10px] font-semibold text-slate-700">
                  #{idx + 1}: {lap.distanceKm >= 1 ? `${lap.distanceKm.toFixed(1)}km` : `${Math.round(lap.distanceKm * 1000)}m`} ({formatTime(lap.timeSeconds)} · {formatTime(lap.paceSeconds)}/km)
                </span>
              ))}
              {run.cooldown && (
                <span className="bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-lg text-[10px] font-semibold text-amber-800">
                  {t('splits.cooldownShort')}: {run.cooldown.distanceKm >= 1 ? `${run.cooldown.distanceKm.toFixed(1)}km` : `${Math.round(run.cooldown.distanceKm * 1000)}m`} ({formatTime(run.cooldown.timeSeconds)})
                </span>
              )}
            </div>
          </div>
        )}

        {photos && photos.length > 0 && (
          <div className="space-y-1.5">
            <div className="text-[11px] font-bold text-slate-600">
              {t('splits.photosTitle', { count: photos.length })}
            </div>
            <div className="grid grid-cols-4 gap-1.5">
              {photos.map((p, idx) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => onOpenPhoto?.(idx)}
                  className="aspect-square rounded-xl overflow-hidden border border-slate-200 hover:border-blue-400 transition-all"
                >
                  <img
                    src={p.dataUrl}
                    alt={p.name || t('splits.photoAlt', { num: idx + 1 })}
                    className="w-full h-full object-cover"
                  />
                </button>
              ))}
            </div>
          </div>
        )}

        {run.notes && (
          <div className="bg-slate-50 border border-slate-100 rounded-2xl p-3 text-xs text-slate-600 italic">
            "{run.notes}"
          </div>
        )}

        {shoeLabel && (
          <div className="flex items-center space-x-1.5 text-xs text-slate-600 font-semibold">
            <Footprints className="w-3.5 h-3.5 text-blue-600" />
            <span>{t('splits.shoe')}: {shoeLabel}</span>
          </div>
        )}

        {(run.source === 'strava_api' || isSafeStravaUrl(run.stravaUrl)) && (
          <div className="flex items-center justify-between gap-2 flex-wrap pt-1">
            {isSafeStravaUrl(run.stravaUrl) ? (
              <a
                href={run.stravaUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center space-x-1.5 text-xs font-bold underline text-[#FC4C02] hover:opacity-80"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>{t('splits.viewOnStrava')}</span>
              </a>
            ) : <span />}
            <a
              href="https://www.strava.com"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#FC4C02]/10 border border-[#FC4C02]/25 text-[10px] font-black uppercase tracking-wider text-[#FC4C02]"
            >
              <span>Powered by STRAVA</span>
            </a>
          </div>
        )}

        {onGenerateWorkoutPlan && (
          <div className="grid grid-cols-1 gap-2 pt-1">
            <button
              type="button"
              onClick={() => {
                onClose();
                onGenerateWorkoutPlan(run, 'trail');
              }}
              className="w-full bg-emerald-50 hover:bg-emerald-100 text-emerald-900 border border-emerald-200 py-2.5 px-3 rounded-xl font-bold text-xs inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
            >
              <span>⛰️</span>
              <span>Gerar Planilha/Instrução Trail para este treino</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onClose();
                onGenerateWorkoutPlan(run, 'run');
              }}
              className="w-full bg-indigo-50 hover:bg-indigo-100 text-indigo-900 border border-indigo-200 py-2.5 px-3 rounded-xl font-bold text-xs inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
            >
              <span>🏃</span>
              <span>Gerar Planilha/Instrução Run para este treino</span>
            </button>
          </div>
        )}

        <div className="flex space-x-2 pt-1">
          <button
            type="button"
            onClick={() => {
              onClose();
              onEdit(run);
            }}
            className="flex-1 bg-slate-100 hover:bg-slate-200 text-slate-700 py-2.5 rounded-xl font-bold text-xs inline-flex items-center justify-center space-x-1.5"
          >
            <Edit3 className="w-3.5 h-3.5" />
            <span>{t('splits.edit')}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              onClose();
              onShare(run);
            }}
            className="flex-1 bg-blue-600 hover:bg-blue-700 text-white py-2.5 rounded-xl font-bold text-xs inline-flex items-center justify-center space-x-1.5 shadow-sm"
          >
            <Share2 className="w-3.5 h-3.5" />
            <span>{t('splits.shareCard')}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
