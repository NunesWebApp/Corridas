/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  X,
  Play,
  Pause,
  Square,
  Check,
  AlertTriangle,
  Navigation,
  Maximize2,
  Minimize2,
  Mountain,
  Sun,
  RotateCcw,
  Trash2,
  Footprints,
  Flag,
} from 'lucide-react';
import type { LapItem, Run } from '../App';
import type { Shoe } from './ShoeTrackerModal';
import {
  computeElevationGainStep,
  computeInstantPaceSeconds,
  computeLiveGapPaceSeconds,
  encodePolyline,
  formatClock,
  formatKmDisplay,
  formatPaceDisplay,
  getGpsSignalInfo,
  shouldAcceptGpsPoint,
  type GpsPoint,
} from '../utils/gpsTracker';

interface LiveTrackerModalProps {
  shoes: Shoe[];
  initialWorkoutType?: Run['type'];
  onSaveRun: (run: Run) => void;
  onClose: () => void;
}

type TrackerPhase = 'idle' | 'running' | 'paused' | 'confirm_finish';

const WORKOUT_TYPES: Array<Run['type']> = [
  'Treino',
  'Leve',
  'Longão',
  'Intervalado',
  'Ritmo',
  'Prova',
  'Trail',
];

function getLocalDateStr(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate()
  ).padStart(2, '0')}`;
}

function getLocalTimeStr(d: Date): string {
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function LiveRouteCanvas({
  points,
  signalAccuracy,
  isRunning,
  isTrail,
  expanded,
}: {
  points: GpsPoint[];
  signalAccuracy: number | null;
  isRunning: boolean;
  isTrail: boolean;
  expanded: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = canvas.getBoundingClientRect();
    const width = Math.max(200, Math.round(rect.width));
    const height = Math.max(120, Math.round(rect.height));
    canvas.width = width * dpr;
    canvas.height = height * dpr;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.scale(dpr, dpr);

    // Background deep navy surface
    ctx.fillStyle = '#0c1326';
    ctx.fillRect(0, 0, width, height);

    // Subtle tactical grid
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
    ctx.lineWidth = 1;
    const step = 28;
    for (let x = 0; x < width; x += step) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
      ctx.stroke();
    }
    for (let y = 0; y < height; y += step) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
    }

    // Center radar rings when waiting for GPS points
    if (points.length === 0) {
      const cx = width / 2;
      const cy = height / 2;
      [26, 52, 80].forEach((r, idx) => {
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(245, 158, 11, ${0.28 - idx * 0.08})`;
        ctx.lineWidth = 1.25;
        ctx.stroke();
      });
      ctx.beginPath();
      ctx.arc(cx, cy, 6, 0, Math.PI * 2);
      ctx.fillStyle = isRunning ? '#f59e0b' : '#38bdf8';
      ctx.fill();
      return;
    }

    const padding = 26;
    let minLat = Infinity;
    let maxLat = -Infinity;
    let minLng = Infinity;
    let maxLng = -Infinity;
    for (const p of points) {
      if (p.lat < minLat) minLat = p.lat;
      if (p.lat > maxLat) maxLat = p.lat;
      if (p.lng < minLng) minLng = p.lng;
      if (p.lng > maxLng) maxLng = p.lng;
    }

    const midLatRad = ((minLat + maxLat) / 2) * (Math.PI / 180);
    const cosLat = Math.max(0.2, Math.cos(midLatRad));
    const latSpan = Math.max(maxLat - minLat, 0.0005);
    const lngSpan = Math.max(maxLng - minLng, 0.0005 / cosLat);

    const availW = Math.max(20, width - padding * 2);
    const availH = Math.max(20, height - padding * 2);
    const scale = Math.min(availW / (lngSpan * cosLat), availH / latSpan);

    const drawnW = lngSpan * cosLat * scale;
    const drawnH = latSpan * scale;
    const offsetX = (width - drawnW) / 2;
    const offsetY = (height - drawnH) / 2;

    const toXY = (p: GpsPoint) => ({
      x: offsetX + (p.lng - (minLng + maxLng) / 2 + lngSpan / 2) * cosLat * scale,
      y: offsetY + ((minLat + maxLat) / 2 + latSpan / 2 - p.lat) * scale,
    });

    if (points.length >= 2) {
      const firstXY = toXY(points[0]);
      const lastXY = toXY(points[points.length - 1]);

      // Outer glow trail
      ctx.beginPath();
      ctx.moveTo(firstXY.x, firstXY.y);
      for (let i = 1; i < points.length; i++) {
        const pt = toXY(points[i]);
        ctx.lineTo(pt.x, pt.y);
      }
      ctx.strokeStyle = isTrail ? 'rgba(16, 185, 129, 0.30)' : 'rgba(245, 158, 11, 0.28)';
      ctx.lineWidth = 10;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.stroke();

      // Main crisp gradient line
      const grad = ctx.createLinearGradient(firstXY.x, firstXY.y, lastXY.x, lastXY.y);
      grad.addColorStop(0, isTrail ? '#34d399' : '#38bdf8');
      grad.addColorStop(1, isTrail ? '#10b981' : '#f59e0b');
      ctx.beginPath();
      ctx.moveTo(firstXY.x, firstXY.y);
      for (let i = 1; i < points.length; i++) {
        const pt = toXY(points[i]);
        ctx.lineTo(pt.x, pt.y);
      }
      ctx.strokeStyle = grad;
      ctx.lineWidth = 4;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.stroke();

      // Start pin (emerald)
      ctx.beginPath();
      ctx.arc(firstXY.x, firstXY.y, 5.5, 0, Math.PI * 2);
      ctx.fillStyle = '#10b981';
      ctx.fill();
      ctx.strokeStyle = '#0c1326';
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    // Current position halo & runner dot
    const curr = toXY(points[points.length - 1]);
    ctx.beginPath();
    ctx.arc(curr.x, curr.y, signalAccuracy && signalAccuracy <= 12 ? 12 : 18, 0, Math.PI * 2);
    ctx.fillStyle = isRunning
      ? isTrail
        ? 'rgba(16, 185, 129, 0.25)'
        : 'rgba(245, 158, 11, 0.2)'
      : 'rgba(56, 189, 248, 0.2)';
    ctx.fill();

    ctx.beginPath();
    ctx.arc(curr.x, curr.y, 6, 0, Math.PI * 2);
    ctx.fillStyle = isRunning ? (isTrail ? '#10b981' : '#f59e0b') : '#38bdf8';
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2.2;
    ctx.stroke();
  }, [points, signalAccuracy, isRunning, isTrail, expanded]);

  return (
    <canvas
      ref={canvasRef}
      className={`w-full block transition-all duration-300 ${expanded ? 'h-64' : 'h-40'}`}
    />
  );
}

export default function LiveTrackerModal({
  shoes,
  initialWorkoutType = 'Treino',
  onSaveRun,
  onClose,
}: LiveTrackerModalProps) {
  const { t } = useTranslation();
  const [phase, setPhase] = useState<TrackerPhase>('idle');
  const [workoutType, setWorkoutType] = useState<Run['type']>(initialWorkoutType);
  const [autoDetectedTrail, setAutoDetectedTrail] = useState(false);
  const [shoeId, setShoeId] = useState<string>(() => {
    const firstActive = shoes.find(s => s.active);
    return firstActive?.id || '';
  });
  const [notes, setNotes] = useState('');
  const [paceMode, setPaceMode] = useState<'avg' | 'instant'>('avg');
  const [mapExpanded, setMapExpanded] = useState(false);

  // Live metrics
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [totalMeters, setTotalMeters] = useState(0);
  const [elevationGain, setElevationGain] = useState(0);
  const [instantPaceSec, setInstantPaceSec] = useState(0);
  const [points, setPoints] = useState<GpsPoint[]>([]);
  const [laps, setLaps] = useState<LapItem[]>([]);
  const [signalAccuracy, setSignalAccuracy] = useState<number | null>(null);
  const [gpsError, setGpsError] = useState('');
  const [discardWarn, setDiscardWarn] = useState(false);
  const [wakeLockActive, setWakeLockActive] = useState(false);
  const [startedAt, setStartedAt] = useState<Date | null>(null);

  // Refs for accurate timer & geolocation callbacks without stale closures
  const phaseRef = useRef<TrackerPhase>('idle');
  const watchIdRef = useRef<number | null>(null);
  const lastAcceptedRef = useRef<GpsPoint | null>(null);
  const refAltitudeRef = useRef<number | null>(null);
  const totalMetersRef = useRef(0);
  const elevationGainRef = useRef(0);
  const elapsedSecondsRef = useRef(0);
  const activeSegmentStartRef = useRef<number | null>(null);
  const accumulatedMsRef = useRef(0);
  const recentSamplesRef = useRef<Array<{ timestamp: number; totalMeters: number }>>([]);
  const lastSplitMetersRef = useRef(0);
  const lastSplitSecRef = useRef(0);
  const wakeLockRef = useRef<WakeLockSentinel | null>(null);

  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  const releaseWakeLock = useCallback(async () => {
    try {
      if (wakeLockRef.current) {
        await wakeLockRef.current.release();
        wakeLockRef.current = null;
      }
    } catch {
      // ignore release failures
    } finally {
      setWakeLockActive(false);
    }
  }, []);

  const requestWakeLock = useCallback(async () => {
    try {
      if (typeof navigator !== 'undefined' && 'wakeLock' in navigator) {
        const sentinel = await navigator.wakeLock.request('screen');
        wakeLockRef.current = sentinel;
        setWakeLockActive(true);
        sentinel.addEventListener('release', () => {
          wakeLockRef.current = null;
          setWakeLockActive(false);
        });
      }
    } catch {
      setWakeLockActive(false);
    }
  }, []);

  const stopGpsWatch = useCallback(() => {
    if (watchIdRef.current !== null && typeof navigator !== 'undefined' && navigator.geolocation) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
  }, []);

  const startGpsWatch = useCallback(() => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGpsError(t('liveGps.errUnsupported'));
      return;
    }
    if (watchIdRef.current !== null) return;

    setGpsError('');
    watchIdRef.current = navigator.geolocation.watchPosition(
      position => {
        const { latitude, longitude, altitude, accuracy } = position.coords;
        setSignalAccuracy(Number.isFinite(accuracy) ? accuracy : null);
        setGpsError('');

        if (phaseRef.current !== 'running') {
          // Still show live preview dot when idle without recording distance
          if (Number.isFinite(accuracy) && accuracy <= 30 && phaseRef.current === 'idle') {
            setPoints([
              {
                lat: latitude,
                lng: longitude,
                altitude: typeof altitude === 'number' ? altitude : null,
                accuracy,
                timestamp: position.timestamp || Date.now(),
              },
            ]);
          }
          return;
        }

        const candidate: GpsPoint = {
          lat: latitude,
          lng: longitude,
          altitude: typeof altitude === 'number' ? altitude : null,
          accuracy,
          timestamp: position.timestamp || Date.now(),
        };

        const check = shouldAcceptGpsPoint(lastAcceptedRef.current, candidate, 30);
        if (!check.accept) return;

        lastAcceptedRef.current = candidate;
        const nextTotalMeters = totalMetersRef.current + check.distanceMeters;
        totalMetersRef.current = nextTotalMeters;

        setTotalMeters(nextTotalMeters);
        setPoints(prev => [...prev, candidate]);

        // Hysteresis elevation gain tracking (accurately captures gradual sustained climbs)
        const elevStep = computeElevationGainStep(refAltitudeRef.current, candidate.altitude, 3, 40);
        refAltitudeRef.current = elevStep.nextRefAltitude;
        if (elevStep.gainMeters > 0) {
          elevationGainRef.current += elevStep.gainMeters;
          setElevationGain(elevationGainRef.current);
        }

        // Update rolling instant pace window
        recentSamplesRef.current.push({
          timestamp: candidate.timestamp,
          totalMeters: nextTotalMeters,
        });
        if (recentSamplesRef.current.length > 60) {
          recentSamplesRef.current = recentSamplesRef.current.slice(-60);
        }
        const computedInstant = computeInstantPaceSeconds(recentSamplesRef.current);
        if (computedInstant > 0) {
          setInstantPaceSec(computedInstant);
        }

        // Automatic 1 km splits
        const completedKmCount = Math.floor(nextTotalMeters / 1000);
        const prevCompletedKmCount = Math.floor(lastSplitMetersRef.current / 1000);
        if (completedKmCount > prevCompletedKmCount) {
          const nowElapsed = elapsedSecondsRef.current;
          const lapSec = Math.max(1, Math.round(nowElapsed - lastSplitSecRef.current));
          const lapDistKm = 1;
          lastSplitMetersRef.current = completedKmCount * 1000;
          lastSplitSecRef.current = nowElapsed;

          setLaps(prev => [
            ...prev,
            {
              distanceKm: lapDistKm,
              timeSeconds: lapSec,
              paceSeconds: lapSec,
            },
          ]);
        }
      },
      err => {
        if (err.code === err.PERMISSION_DENIED) {
          setGpsError(t('liveGps.errDenied'));
        } else if (err.code === err.POSITION_UNAVAILABLE) {
          setGpsError(t('liveGps.errUnavailable'));
        } else if (err.code === err.TIMEOUT) {
          setGpsError(t('liveGps.errTimeout'));
        } else {
          setGpsError(t('liveGps.errGeneric'));
        }
      },
      {
        enableHighAccuracy: true,
        maximumAge: 2000,
        timeout: 15000,
      }
    );
  }, [t]);

  // Smooth stopwatch tick while running
  useEffect(() => {
    if (phase !== 'running') return;
    const timer = window.setInterval(() => {
      if (activeSegmentStartRef.current === null) return;
      const totalSec =
        (accumulatedMsRef.current + (Date.now() - activeSegmentStartRef.current)) / 1000;
      elapsedSecondsRef.current = totalSec;
      setElapsedSeconds(totalSec);
    }, 250);
    return () => window.clearInterval(timer);
  }, [phase]);

  // Re-acquire Wake Lock when returning from background tab while running
  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState === 'visible' && phaseRef.current === 'running') {
        void requestWakeLock();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, [requestWakeLock]);

  // Cleanup GPS + Wake Lock on unmount
  useEffect(() => {
    startGpsWatch();
    return () => {
      stopGpsWatch();
      void releaseWakeLock();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleStart = () => {
    setStartedAt(new Date());
    activeSegmentStartRef.current = Date.now();
    accumulatedMsRef.current = 0;
    lastAcceptedRef.current = null;
    refAltitudeRef.current = null;
    totalMetersRef.current = 0;
    elevationGainRef.current = 0;
    elapsedSecondsRef.current = 0;
    lastSplitMetersRef.current = 0;
    lastSplitSecRef.current = 0;
    recentSamplesRef.current = [];
    setPoints([]);
    setLaps([]);
    setTotalMeters(0);
    setElapsedSeconds(0);
    setElevationGain(0);
    setInstantPaceSec(0);
    setAutoDetectedTrail(false);
    setDiscardWarn(false);
    setPhase('running');
    startGpsWatch();
    void requestWakeLock();
  };

  const handlePause = () => {
    if (activeSegmentStartRef.current !== null) {
      accumulatedMsRef.current += Date.now() - activeSegmentStartRef.current;
      activeSegmentStartRef.current = null;
    }
    setPhase('paused');
    void releaseWakeLock();
  };

  const handleResume = () => {
    activeSegmentStartRef.current = Date.now();
    // Break segment jump risk by clearing previous accepted point & altitude ref gracefully
    lastAcceptedRef.current = null;
    refAltitudeRef.current = null;
    recentSamplesRef.current = [];
    setInstantPaceSec(0);
    setPhase('running');
    startGpsWatch();
    void requestWakeLock();
  };

  const handleOpenFinishConfirm = () => {
    if (phase === 'running') {
      if (activeSegmentStartRef.current !== null) {
        accumulatedMsRef.current += Date.now() - activeSegmentStartRef.current;
        activeSegmentStartRef.current = null;
      }
    }
    // Auto-detect Trail criterion (>= 100m D+ and >= 15m/km) if user left default 'Treino'
    const currentKm = totalMetersRef.current / 1000;
    const currentElev = Math.round(elevationGainRef.current);
    if (
      workoutType === 'Treino' &&
      currentElev >= 100 &&
      (currentKm > 0 ? currentElev / currentKm >= 15 : true)
    ) {
      setWorkoutType('Trail');
      setAutoDetectedTrail(true);
    }
    setDiscardWarn(false);
    setPhase('confirm_finish');
    void releaseWakeLock();
  };

  const handleCancelFinish = () => {
    setDiscardWarn(false);
    setPhase('paused');
  };

  const handleSafeClose = () => {
    if (phase === 'running' || phase === 'paused') {
      handleOpenFinishConfirm();
      return;
    }
    stopGpsWatch();
    void releaseWakeLock();
    onClose();
  };

  const handleDiscard = () => {
    if (!discardWarn) {
      setDiscardWarn(true);
      return;
    }
    stopGpsWatch();
    void releaseWakeLock();
    onClose();
  };

  const distanceKm = totalMeters / 1000;
  const avgPaceSec = distanceKm >= 0.02 && elapsedSeconds > 0 ? elapsedSeconds / distanceKm : 0;
  const displayedPaceSec = paceMode === 'instant' && instantPaceSec > 0 ? instantPaceSec : avgPaceSec;
  const roundedElevation = Math.round(elevationGain);
  const liveGapPaceSec = useMemo(
    () => (roundedElevation >= 10 && avgPaceSec > 0 ? computeLiveGapPaceSeconds(avgPaceSec, distanceKm, roundedElevation) : undefined),
    [avgPaceSec, distanceKm, roundedElevation]
  );
  const equivalentKm = roundedElevation >= 10 ? distanceKm + roundedElevation / 100 : undefined;
  const elevationPerKm = roundedElevation >= 10 && distanceKm > 0.05 ? Math.round(roundedElevation / distanceKm) : 0;
  const isTrailMode = workoutType === 'Trail';
  const signalInfo = useMemo(() => getGpsSignalInfo(signalAccuracy), [signalAccuracy]);

  const canSave = distanceKm >= 0.01 && Math.round(elapsedSeconds) >= 5;

  const handleSaveRun = () => {
    if (!canSave) return;
    const now = startedAt || new Date();
    const roundedTimeSec = Math.max(1, Math.round(elapsedSeconds));
    const finalDistKm = Number(distanceKm.toFixed(2));
    const finalPaceSec = Math.max(1, Math.round(roundedTimeSec / finalDistKm));
    const finalElevation = elevationGain >= 1 ? Math.round(elevationGain) : undefined;
    const finalGapPace =
      finalElevation && finalElevation > 0
        ? computeLiveGapPaceSeconds(finalPaceSec, finalDistKm, finalElevation)
        : undefined;
    const polyline = encodePolyline(points.map(p => ({ lat: p.lat, lng: p.lng })));

    // Append final partial lap if there's meaningful remaining distance (> 100m)
    const remainingMeters = totalMeters - lastSplitMetersRef.current;
    const finalLaps: LapItem[] = [...laps];
    if (finalLaps.length > 0 && remainingMeters >= 100) {
      const remKm = Number((remainingMeters / 1000).toFixed(2));
      const remSec = Math.max(1, Math.round(roundedTimeSec - lastSplitSecRef.current));
      finalLaps.push({
        distanceKm: remKm,
        timeSeconds: remSec,
        paceSeconds: Math.round(remSec / remKm),
      });
    }

    const newRun: Run = {
      id: Date.now().toString(),
      date: getLocalDateStr(now),
      startTime: getLocalTimeStr(now),
      distance: finalDistKm,
      timeSeconds: roundedTimeSec,
      paceSeconds: finalPaceSec,
      type: workoutType,
      ...(finalElevation !== undefined ? { elevationGain: finalElevation } : {}),
      ...(finalGapPace !== undefined ? { gapPaceSeconds: finalGapPace } : {}),
      ...(polyline ? { summaryPolyline: polyline } : {}),
      ...(shoeId ? { shoeId } : {}),
      ...(notes.trim() ? { notes: notes.trim().slice(0, 500) } : {}),
      ...(finalLaps.length > 0 ? { laps: finalLaps } : {}),
      source: 'gps_live',
    };

    stopGpsWatch();
    void releaseWakeLock();
    onSaveRun(newRun);
  };

  const signalBarCount =
    signalInfo.level === 'strong' ? 3 : signalInfo.level === 'medium' ? 2 : signalInfo.level === 'weak' ? 1 : 0;
  const signalColorClass =
    signalInfo.level === 'strong'
      ? 'text-emerald-400'
      : signalInfo.level === 'medium'
        ? 'text-amber-400'
        : signalInfo.level === 'weak'
          ? 'text-rose-400'
          : 'text-slate-400';

  const signalLabel =
    signalInfo.level === 'strong'
      ? t('liveGps.signalStrong')
      : signalInfo.level === 'medium'
        ? t('liveGps.signalMedium')
        : signalInfo.level === 'weak'
          ? t('liveGps.signalWeak')
          : t('liveGps.signalWaiting');

  return (
    <div
      className="fixed inset-0 z-50 bg-[#101830] text-white flex flex-col overflow-hidden"
      role="dialog"
      aria-modal="true"
      aria-label={t('liveGps.dialogAria')}
    >
      {/* Top Bar */}
      <header className="px-4 pt-[max(0.9rem,env(safe-area-inset-top))] pb-3 border-b border-white/10 flex items-center justify-between gap-2 shrink-0 bg-[#101830]/95 backdrop-blur-md">
        <div className="flex items-center gap-2.5 min-w-0">
          {/* GPS Signal Bars */}
          <div className="flex items-center gap-1.5 bg-[#1a2342] border border-white/10 rounded-full px-3 py-1.5">
            <div className="flex items-end gap-0.5 h-3.5" aria-hidden="true">
              {[1, 2, 3].map(bar => (
                <span
                  key={bar}
                  className={`w-1 rounded-full transition-colors ${
                    bar <= signalBarCount
                      ? signalInfo.level === 'strong'
                        ? 'bg-emerald-400'
                        : signalInfo.level === 'medium'
                          ? 'bg-amber-400'
                          : 'bg-rose-400'
                      : 'bg-white/15'
                  }`}
                  style={{ height: `${bar * 4 + 2}px` }}
                />
              ))}
            </div>
            <span className={`text-[11px] font-bold tracking-tight ${signalColorClass} whitespace-nowrap`}>
              GPS {signalLabel}
              {signalInfo.accuracyMeters !== null ? ` (±${signalInfo.accuracyMeters}m)` : ''}
            </span>
          </div>

          {wakeLockActive && (
            <span
              className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-300 bg-amber-500/15 border border-amber-400/25 px-2 py-1 rounded-full shrink-0"
              title={t('liveGps.wakeLockTitle')}
            >
              <Sun className="w-3 h-3" />
              <span className="hidden xs:inline">{t('liveGps.wakeLockLabel')}</span>
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={handleSafeClose}
          className="w-9 h-9 rounded-full bg-[#1a2342] hover:bg-white/15 border border-white/10 flex items-center justify-center text-slate-200 transition-colors cursor-pointer shrink-0"
          aria-label={t('liveGps.closeAria')}
        >
          <X className="w-5 h-5" />
        </button>
      </header>

      {/* Main Scrollable Body */}
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4 max-w-md w-full mx-auto">
        {gpsError && (
          <div className="rounded-2xl bg-rose-500/15 border border-rose-400/35 px-3.5 py-2.5 flex items-start gap-2.5 text-xs text-rose-100">
            <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
            <p className="leading-snug">{gpsError}</p>
          </div>
        )}

        {/* Live Map Card */}
        <div className="relative rounded-3xl overflow-hidden border border-white/10 shadow-xl bg-[#0c1326]">
          <LiveRouteCanvas
            points={points}
            signalAccuracy={signalAccuracy}
            isRunning={phase === 'running'}
            isTrail={isTrailMode}
            expanded={mapExpanded}
          />
          <div className="absolute top-2.5 left-2.5 flex items-center gap-1.5">
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#101830]/85 backdrop-blur-xs border border-white/10 text-[10px] font-bold text-slate-200">
              <Navigation className="w-3 h-3 text-amber-400" />
              {phase === 'running'
                ? t('liveGps.recording')
                : phase === 'paused'
                  ? t('liveGps.paused')
                  : phase === 'confirm_finish'
                    ? t('liveGps.summary')
                    : points.length > 0
                      ? t('liveGps.ready')
                      : t('liveGps.waiting')}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setMapExpanded(prev => !prev)}
            className="absolute top-2.5 right-2.5 w-8 h-8 rounded-full bg-[#101830]/85 hover:bg-[#1a2342] border border-white/10 text-slate-200 flex items-center justify-center cursor-pointer"
            title={mapExpanded ? t('liveGps.collapseMap') : t('liveGps.expandMap')}
            aria-label={mapExpanded ? t('liveGps.collapseMap') : t('liveGps.expandMap')}
          >
            {mapExpanded ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
          </button>
          {points.length === 0 && (
            <div className="absolute inset-x-0 bottom-2.5 text-center pointer-events-none">
              <span className="text-[10px] font-semibold text-slate-400 bg-[#101830]/80 px-2.5 py-1 rounded-full border border-white/10">
                {t('liveGps.filterHint')}
              </span>
            </div>
          )}
        </div>

        {phase === 'confirm_finish' ? (
          /* Finish & Save Confirmation Card */
          <div className="bg-[#1a2342] rounded-3xl border border-amber-400/30 p-5 space-y-4 shadow-xl animate-in fade-in">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-2xl bg-amber-500/20 border border-amber-400/30 flex items-center justify-center text-amber-400">
                  <Flag className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-sm font-extrabold text-white">{t('liveGps.finishTitle')}</h2>
                  <p className="text-[11px] text-slate-400">{t('liveGps.finishSubtitle')}</p>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div className="bg-[#101830] rounded-2xl p-3 border border-white/10">
                <span className="text-[10px] uppercase font-bold tracking-wider text-slate-400 block">
                  {t('liveGps.distance')}
                </span>
                <span className="text-xl font-black text-amber-400 tabular-nums">
                  {formatKmDisplay(distanceKm)} <span className="text-xs font-bold text-slate-300">km</span>
                </span>
                {equivalentKm !== undefined && (
                  <span className="block text-[10px] font-bold text-emerald-300 mt-0.5">
                    Eq. {formatKmDisplay(equivalentKm)} km (Naismith)
                  </span>
                )}
              </div>
              <div className="bg-[#101830] rounded-2xl p-3 border border-white/10">
                <span className="text-[10px] uppercase font-bold tracking-wider text-slate-400 block">
                  {t('liveGps.time')}
                </span>
                <span className="text-xl font-black text-white tabular-nums">
                  {formatClock(elapsedSeconds)}
                </span>
              </div>
              <div className="bg-[#101830] rounded-2xl p-3 border border-white/10">
                <span className="text-[10px] uppercase font-bold tracking-wider text-slate-400 block">
                  {t('liveGps.avgPace')}
                </span>
                <span className="text-lg font-extrabold text-sky-300 tabular-nums">
                  {formatPaceDisplay(avgPaceSec)}<span className="text-[11px] font-semibold text-slate-400">/km</span>
                </span>
                {liveGapPaceSec !== undefined && (
                  <span className="block text-[10px] font-bold text-emerald-300 mt-0.5">
                    GAP {formatPaceDisplay(liveGapPaceSec)}/km
                  </span>
                )}
              </div>
              <div className="bg-[#101830] rounded-2xl p-3 border border-white/10">
                <span className="text-[10px] uppercase font-bold tracking-wider text-slate-400 block">
                  {t('liveGps.elevation')}
                </span>
                <span className="text-lg font-extrabold text-emerald-300 tabular-nums">
                  +{roundedElevation} m
                </span>
                {elevationPerKm > 0 && (
                  <span className="block text-[10px] font-semibold text-slate-400 mt-0.5">
                    {elevationPerKm} m/km
                  </span>
                )}
              </div>
            </div>

            {autoDetectedTrail && workoutType === 'Trail' && (
              <div className="rounded-xl bg-emerald-500/15 border border-emerald-400/35 px-3 py-2 flex items-center gap-2 text-[11px] font-semibold text-emerald-200">
                <Mountain className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>Treino classificado automaticamente como Trail pela altimetria (D+ ≥ 100 m e ≥ 15 m/km).</span>
              </div>
            )}

            {/* Workout Type & Shoe */}
            <div className="space-y-2.5">
              <label className="block text-[10px] uppercase font-bold tracking-wider text-slate-400">
                {t('liveGps.workoutType')}
              </label>
              <div className="grid grid-cols-3 gap-1.5">
                {WORKOUT_TYPES.map(type => (
                  <button
                    key={type}
                    type="button"
                    onClick={() => {
                      setWorkoutType(type);
                      setAutoDetectedTrail(false);
                    }}
                    className={`py-2 px-2 rounded-xl text-xs font-bold border transition-colors cursor-pointer inline-flex items-center justify-center gap-1 ${
                      workoutType === type
                        ? type === 'Trail'
                          ? 'bg-emerald-500 text-slate-950 border-emerald-400'
                          : 'bg-amber-500 text-slate-950 border-amber-400'
                        : 'bg-[#101830] text-slate-300 border-white/10 hover:border-white/25'
                    }`}
                  >
                    {type === 'Trail' && <Mountain className="w-3 h-3" />}
                    <span>{t(`workoutTypes.${type}`, { defaultValue: type })}</span>
                  </button>
                ))}
              </div>
            </div>

            {shoes.length > 0 && (
              <div className="space-y-1.5">
                <label className="block text-[10px] uppercase font-bold tracking-wider text-slate-400">
                  {t('liveGps.shoeUsed')}
                </label>
                <select
                  value={shoeId}
                  onChange={e => setShoeId(e.target.value)}
                  className="w-full bg-[#101830] border border-white/15 rounded-xl px-3 py-2.5 text-xs font-semibold text-white focus:outline-none focus:ring-2 focus:ring-amber-400/40"
                >
                  <option value="">{t('liveGps.noShoe')}</option>
                  {shoes.map(shoe => (
                    <option key={shoe.id} value={shoe.id}>
                      {shoe.brand ? `${shoe.brand} ` : ''}
                      {shoe.name}
                      {shoe.nickname ? ` (${shoe.nickname})` : ''}
                      {!shoe.active ? ` · ${t('liveGps.inactiveTag')}` : ''}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="space-y-1.5">
              <label className="block text-[10px] uppercase font-bold tracking-wider text-slate-400">
                {t('liveGps.notesLabel')}
              </label>
              <textarea
                value={notes}
                onChange={e => setNotes(e.target.value)}
                placeholder={t('liveGps.notesPlaceholder')}
                rows={2}
                maxLength={500}
                className="w-full bg-[#101830] border border-white/15 rounded-xl px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-amber-400/40 resize-none"
              />
            </div>

            {!canSave && (
              <p className="text-[11px] font-semibold text-amber-300 bg-amber-500/15 border border-amber-400/25 rounded-xl px-3 py-2">
                {t('liveGps.minSaveHint')}
              </p>
            )}

            <div className="space-y-2 pt-1">
              <button
                type="button"
                disabled={!canSave}
                onClick={handleSaveRun}
                className="w-full py-3.5 rounded-2xl bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-slate-950 font-black text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <Check className="w-5 h-5 stroke-[2.5]" />
                <span>{t('liveGps.saveBtn')}</span>
              </button>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={handleCancelFinish}
                  className="py-2.5 rounded-xl bg-[#101830] hover:bg-white/10 text-slate-200 border border-white/15 text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>{t('liveGps.continueBtn')}</span>
                </button>
                <button
                  type="button"
                  onClick={handleDiscard}
                  className={`py-2.5 rounded-xl border text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                    discardWarn
                      ? 'bg-rose-600 text-white border-rose-500'
                      : 'bg-rose-500/10 text-rose-300 border-rose-400/25 hover:bg-rose-500/20'
                  }`}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{discardWarn ? t('liveGps.confirmDiscard') : t('liveGps.discardBtn')}</span>
                </button>
              </div>
            </div>
          </div>
        ) : (
          <>
            {/* Hero Watch Distance Readout */}
            <div className="bg-[#1a2342] rounded-3xl border border-white/10 px-5 py-5 text-center shadow-lg">
              <span className="text-[10px] font-bold uppercase tracking-[0.2em] text-amber-400/90">
                {t('liveGps.accumDist')}
              </span>
              <div className="mt-1 flex items-baseline justify-center gap-1.5">
                <span className="text-6xl font-black tracking-tight tabular-nums leading-none text-white">
                  {formatKmDisplay(distanceKm)}
                </span>
                <span className="text-xl font-bold text-slate-400">km</span>
              </div>
            </div>

            {/* 3 Elevated Watch Metrics */}
            <div className="grid grid-cols-3 gap-2.5">
              <div className="bg-[#1a2342] rounded-2xl border border-white/10 p-3 text-center">
                <span className="block text-[9px] font-bold uppercase tracking-wider text-slate-400">
                  {t('liveGps.time')}
                </span>
                <span className="block mt-1 text-lg font-black tabular-nums text-white leading-tight">
                  {formatClock(elapsedSeconds)}
                </span>
              </div>

              <button
                type="button"
                onClick={() => setPaceMode(prev => (prev === 'avg' ? 'instant' : 'avg'))}
                className="bg-[#1a2342] hover:bg-[#222d54] rounded-2xl border border-white/10 p-3 text-center transition-colors cursor-pointer"
                title={t('liveGps.paceToggleTitle')}
              >
                <span className="block text-[9px] font-bold uppercase tracking-wider text-amber-400">
                  {paceMode === 'avg' ? t('liveGps.paceAvg') : t('liveGps.paceCurrent')}
                </span>
                <span className="block mt-1 text-lg font-black tabular-nums text-sky-300 leading-tight">
                  {formatPaceDisplay(displayedPaceSec)}
                </span>
              </button>

              <div className="bg-[#1a2342] rounded-2xl border border-white/10 p-3 text-center">
                <span className="flex items-center justify-center gap-0.5 text-[9px] font-bold uppercase tracking-wider text-slate-400">
                  <Mountain className="w-3 h-3 text-emerald-400" />
                  D+
                </span>
                <span className="block mt-1 text-lg font-black tabular-nums text-emerald-300 leading-tight">
                  +{roundedElevation}m
                </span>
              </div>
            </div>

            {/* Live Trail / Elevation Secondary Bar (GAP & Naismith Equivalent) */}
            {(liveGapPaceSec !== undefined || equivalentKm !== undefined) && (
              <div className="flex items-center justify-between gap-2 bg-emerald-500/10 border border-emerald-400/25 rounded-2xl px-3.5 py-2 text-[11px]">
                {liveGapPaceSec !== undefined && (
                  <span className="font-bold text-emerald-200 tabular-nums">
                    GAP: <strong className="text-emerald-300">{formatPaceDisplay(liveGapPaceSec)}/km</strong>
                  </span>
                )}
                {equivalentKm !== undefined && (
                  <span className="font-bold text-slate-200 tabular-nums">
                    Eq. Naismith: <strong className="text-amber-300">{formatKmDisplay(equivalentKm)} km</strong>
                  </span>
                )}
              </div>
            )}

            {/* Auto 1 km Splits */}
            {laps.length > 0 && (
              <div className="bg-[#1a2342] rounded-2xl border border-white/10 p-3 space-y-2">
                <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  {t('liveGps.autoSplits')}
                </span>
                <div className="flex items-center gap-2 overflow-x-auto pb-0.5">
                  {laps.map((lap, idx) => (
                    <div
                      key={idx}
                      className="shrink-0 bg-[#101830] border border-white/10 rounded-xl px-2.5 py-1.5 text-center"
                    >
                      <span className="block text-[9px] font-bold text-amber-400">KM {idx + 1}</span>
                      <span className="block text-xs font-extrabold tabular-nums text-white">
                        {formatPaceDisplay(lap.paceSeconds)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Pre-Run Workout Type & Shoe Selectors */}
            {phase === 'idle' && (
              <div className="bg-[#1a2342] rounded-3xl border border-white/10 p-4 space-y-3">
                <div className="space-y-2">
                  <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    {t('liveGps.workoutType')}
                  </span>
                  <div className="grid grid-cols-3 gap-1.5">
                    {WORKOUT_TYPES.map(type => (
                      <button
                        key={type}
                        type="button"
                        onClick={() => setWorkoutType(type)}
                        className={`py-2 rounded-xl text-xs font-bold border transition-colors cursor-pointer inline-flex items-center justify-center gap-1 ${
                          workoutType === type
                            ? type === 'Trail'
                              ? 'bg-emerald-500 text-slate-950 border-emerald-400'
                              : 'bg-amber-500 text-slate-950 border-amber-400'
                            : 'bg-[#101830] text-slate-300 border-white/10 hover:border-white/25'
                        }`}
                      >
                        {type === 'Trail' && <Mountain className="w-3 h-3" />}
                        <span>{t(`workoutTypes.${type}`, { defaultValue: type })}</span>
                      </button>
                    ))}
                  </div>
                </div>

                {shoes.length > 0 && (
                  <div className="space-y-1.5">
                    <span className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      <Footprints className="w-3 h-3 text-amber-400" />
                      {t('liveGps.shoeLabel')}
                    </span>
                    <select
                      value={shoeId}
                      onChange={e => setShoeId(e.target.value)}
                      className="w-full bg-[#101830] border border-white/15 rounded-xl px-3 py-2 text-xs font-semibold text-white focus:outline-none focus:ring-2 focus:ring-amber-400/40"
                    >
                      <option value="">{t('liveGps.noShoe')}</option>
                      {shoes.map(shoe => (
                        <option key={shoe.id} value={shoe.id}>
                          {shoe.brand ? `${shoe.brand} ` : ''}
                          {shoe.name}
                          {shoe.nickname ? ` (${shoe.nickname})` : ''}
                          {!shoe.active ? ` · ${t('liveGps.inactiveTag')}` : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>

      {/* Bottom Touch Controls */}
      {phase !== 'confirm_finish' && (
        <footer className="px-4 pt-3 pb-[max(1.1rem,env(safe-area-inset-bottom))] border-t border-white/10 bg-[#101830]/95 backdrop-blur-md shrink-0">
          <div className="max-w-md mx-auto">
            {phase === 'idle' && (
              <button
                type="button"
                onClick={handleStart}
                className="w-full py-4 rounded-2xl bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 text-slate-950 font-black text-base shadow-lg shadow-amber-500/25 flex items-center justify-center gap-2.5 active:scale-[0.99] transition-all cursor-pointer"
              >
                <Play className="w-5 h-5 fill-slate-950" />
                <span>{t('liveGps.startBtn')}</span>
              </button>
            )}

            {phase === 'running' && (
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={handlePause}
                  className="py-4 rounded-2xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-sm flex items-center justify-center gap-2 active:scale-[0.98] transition-all cursor-pointer"
                >
                  <Pause className="w-5 h-5 fill-slate-950" />
                  <span>{t('liveGps.pauseBtn')}</span>
                </button>
                <button
                  type="button"
                  onClick={handleOpenFinishConfirm}
                  className="py-4 rounded-2xl bg-[#1a2342] hover:bg-rose-600/90 text-white border border-white/15 font-extrabold text-sm flex items-center justify-center gap-2 active:scale-[0.98] transition-all cursor-pointer"
                >
                  <Square className="w-4 h-4 fill-current" />
                  <span>{t('liveGps.finishBtn')}</span>
                </button>
              </div>
            )}

            {phase === 'paused' && (
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={handleResume}
                  className="py-4 rounded-2xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-sm flex items-center justify-center gap-2 active:scale-[0.98] transition-all cursor-pointer"
                >
                  <Play className="w-5 h-5 fill-slate-950" />
                  <span>{t('liveGps.resumeBtn')}</span>
                </button>
                <button
                  type="button"
                  onClick={handleOpenFinishConfirm}
                  className="py-4 rounded-2xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-sm flex items-center justify-center gap-2 active:scale-[0.98] transition-all cursor-pointer"
                >
                  <Flag className="w-4 h-4" />
                  <span>{t('liveGps.finishBtn')}</span>
                </button>
              </div>
            )}
          </div>
        </footer>
      )}
    </div>
  );
}
