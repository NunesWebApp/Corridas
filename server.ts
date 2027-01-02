import express from 'express';
import http from 'node:http';
import cookieParser from 'cookie-parser';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';
import { registerStravaRoutes } from './server/stravaRoutes.ts';
import { registerTelemetryAndSyncRoutes } from './server/telemetrySyncRoutes.ts';
import { registerPushRoutes, sendPushToInstallation } from './server/pushRoutes.ts';
import { registerCloudRunsRoutes } from './server/cloudRunsRoutes.ts';
import { registerFeedRoutes } from './server/feedRoutes.ts';
import { registerProfileRoutes } from './server/profileRoutes.ts';
import { registerSocialRoutes } from './server/socialRoutes.ts';
import { registerLocalAuthRoutes } from './server/localAuthRoutes.ts';
import { registerSponsorMetricsRoutes } from './server/sponsorMetricsRoutes.ts';
import { registerWorkoutFocusPlanRoutes } from './server/workoutFocusPlanRoutes.ts';
import { registerSportsRoutes } from './server/sportsRoutes.ts';
import { buildRecentHistoryCalibration } from './server/trainingHistorySummary.ts';
import { closePool } from './src/db/index.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

type WorkoutType = 'Treino' | 'Leve' | 'Longão' | 'Intervalado' | 'Ritmo' | 'Prova' | 'Trail';

interface RunRecord {
  id?: string;
  date: string;
  distance: number;
  timeSeconds: number;
  paceSeconds: number;
  type: WorkoutType;
  notes?: string;
  elevationGain?: number;
  temperature?: number;
  weather?: 'Sol' | 'Chuva' | 'Vento';
  avgHr?: number;
  maxHr?: number;
  avgCadence?: number;
  maxCadence?: number;
  avgWatts?: number;
  gapPaceSeconds?: number;
  laps?: Array<{ distanceKm: number; timeSeconds: number; paceSeconds: number }>;
  warmup?: { distanceKm: number; timeSeconds: number };
  cooldown?: { distanceKm: number; timeSeconds: number };
}

interface HeartRateZone {
  zone: string;
  label: string;
  minBpm: number;
  maxBpm: number;
}

interface PaceZone {
  zone: string;
  label: string;
  minPaceSec: number;
  maxPaceSec: number;
  rangeFormatted: string;
}

export interface PlanAnalysis {
  source: 'gemini' | 'algorithm';
  usedHistory: boolean;
  runsAnalyzed: number;
  recentRunsCount: number;
  totalAvailableRuns?: number;
  selectionMode?: 'all' | 'selected';
  totalKmAnalyzed?: number;
  totalElevationAnalyzed?: number;
  avgElevationPerKm?: number;
  lapsRunsCount?: number;
  observedIntervalPaceFormatted?: string | null;
  avgPaceFormatted: string;
  bestPaceFormatted: string;
  weeklyVolumeCurrent: number;
  weeklyVolumeTarget: number;
  maxDistance: number;
  bmi: number;
  bmiCategory: string;
  maxHr: number;
  hrSource: 'observed' | 'tanaka';
  hrRunsCount: number;
  avgHrObserved: number | null;
  maxHrObserved: number | null;
  hrZones: HeartRateZone[];
  paceZones?: PaceZone[];
  loadFactorPercent: number;
  ageFactorNote: string;
  detectedGoal: string | null;
  goalDistanceKm: number | null;
  goalPaceFormatted: string | null;
  trainingBasePaceFormatted: string;
  goalGapSeconds: number | null;
  goalCoachNote: string | null;
}

function buildPaceZones(basePaceSec: number): PaceZone[] {
  const safeBase = Math.max(180, Math.min(900, Math.round(basePaceSec || 360)));
  const clampPace = (s: number) => Math.max(150, Math.min(1200, Math.round(s)));
  const fmtShort = (s: number) => {
    const r = Math.round(s);
    return `${Math.floor(r / 60)}:${String(r % 60).padStart(2, '0')}`;
  };
  const z12Min = clampPace(safeBase + 45);
  const z12Max = clampPace(safeBase + 90);
  const z3Min = clampPace(safeBase - 5);
  const z3Max = clampPace(safeBase + 15);
  const z4Min = clampPace(safeBase - 30);
  const z4Max = clampPace(safeBase - 15);
  const z5Min = clampPace(safeBase - 60);
  const z5Max = clampPace(safeBase - 45);
  return [
    { zone: 'Z1–Z2', label: 'Leve / Trote', minPaceSec: z12Min, maxPaceSec: z12Max, rangeFormatted: `${fmtShort(z12Min)}–${fmtShort(z12Max)}` },
    { zone: 'Z3', label: 'Moderado', minPaceSec: z3Min, maxPaceSec: z3Max, rangeFormatted: `${fmtShort(safeBase)}` },
    { zone: 'Z4', label: 'Ritmado', minPaceSec: z4Min, maxPaceSec: z4Max, rangeFormatted: `${fmtShort(z4Min)}–${fmtShort(z4Max)}` },
    { zone: 'Z5', label: 'Tiro', minPaceSec: z5Min, maxPaceSec: z5Max, rangeFormatted: `${fmtShort(z5Min)}–${fmtShort(z5Max)}` },
  ];
}

function clamp(val: number, min: number, max: number): number {
  const low = Math.min(min, max);
  const high = Math.max(min, max);
  return Math.min(high, Math.max(low, val));
}

function round1(val: number): number {
  return Math.round(val * 10) / 10;
}

function formatPaceMinKm(secondsPerKm: number): string {
  if (!secondsPerKm || isNaN(secondsPerKm) || secondsPerKm <= 0) return '-';
  const rounded = Math.round(secondsPerKm);
  const mins = Math.floor(rounded / 60);
  const secs = rounded % 60;
  return `${mins}:${secs < 10 ? '0' : ''}${secs} min/km`;
}

function formatTimeHMS(totalSeconds: number): string {
  if (!totalSeconds || isNaN(totalSeconds) || totalSeconds <= 0) return '-';
  const rounded = Math.round(totalSeconds);
  const hours = Math.floor(rounded / 3600);
  const minutes = Math.floor((rounded % 3600) / 60);
  const seconds = rounded % 60;
  if (hours > 0) {
    return `${hours}:${minutes < 10 ? '0' : ''}${minutes}:${seconds < 10 ? '0' : ''}${seconds}`;
  }
  return `${minutes}:${seconds < 10 ? '0' : ''}${seconds}`;
}

function getBmiCategory(bmi: number): string {
  if (bmi < 18.5) return 'Abaixo do peso';
  if (bmi < 25) return 'Peso adequado';
  if (bmi < 30) return 'Sobrepeso';
  return 'Obesidade';
}

function parseDateLocal(dateStr: string): Date | null {
  if (!dateStr || typeof dateStr !== 'string') return null;
  const parts = dateStr.split('-').map(Number);
  if (parts.length !== 3 || parts.some(isNaN)) return null;
  return new Date(parts[0], parts[1] - 1, parts[2]);
}

function sanitizeAndSortRuns(rawRuns: any[]): RunRecord[] {
  if (!Array.isArray(rawRuns)) return [];
  const valid: RunRecord[] = [];
  for (const r of rawRuns) {
    const distance = Number(r?.distance);
    const timeSeconds = Number(r?.timeSeconds);
    const paceSecondsRaw = Number(r?.paceSeconds);
    const date = typeof r?.date === 'string' ? r.date : '';
    if (!parseDateLocal(date) || isNaN(distance) || distance <= 0) continue;

    // Recompute pace/time coherently if needed
    let safeTime = timeSeconds > 0 && !isNaN(timeSeconds) ? timeSeconds : 0;
    let safePace = paceSecondsRaw > 0 && !isNaN(paceSecondsRaw) ? paceSecondsRaw : 0;
    if (safeTime > 0) {
      safePace = safeTime / distance;
    } else if (safePace > 0) {
      safeTime = safePace * distance;
    } else {
      continue;
    }

    const allowedTypes: WorkoutType[] = ['Treino', 'Leve', 'Longão', 'Intervalado', 'Ritmo', 'Prova', 'Trail'];
    const type: WorkoutType = allowedTypes.includes(r?.type) ? r.type : 'Treino';

    const rawEle = Number(r?.elevationGain);
    const elevationGain = !isNaN(rawEle) && rawEle >= 0 && rawEle <= 15000 && r?.elevationGain !== '' && r?.elevationGain !== undefined && r?.elevationGain !== null
      ? Math.round(rawEle)
      : undefined;

    const rawTemp = Number(r?.temperature);
    const temperature = !isNaN(rawTemp) && rawTemp >= -20 && rawTemp <= 60 && r?.temperature !== '' && r?.temperature !== undefined && r?.temperature !== null
      ? Math.round(rawTemp * 10) / 10
      : undefined;

    const allowedWeather = ['Sol', 'Chuva', 'Vento'] as const;
    const weather = allowedWeather.includes(r?.weather) ? (r.weather as 'Sol' | 'Chuva' | 'Vento') : undefined;

    const rawAvgHr = Number(r?.avgHr);
    const avgHr = !isNaN(rawAvgHr) && rawAvgHr >= 70 && rawAvgHr <= 230 && r?.avgHr !== '' && r?.avgHr !== undefined && r?.avgHr !== null
      ? Math.round(rawAvgHr)
      : undefined;

    const rawMaxHr = Number(r?.maxHr);
    const maxHr = !isNaN(rawMaxHr) && rawMaxHr >= 80 && rawMaxHr <= 240 && r?.maxHr !== '' && r?.maxHr !== undefined && r?.maxHr !== null
      ? Math.round(rawMaxHr)
      : undefined;

    const rawLaps = Array.isArray(r?.laps) ? r.laps : undefined;
    const laps = rawLaps ? rawLaps.map((l: any) => ({
      distanceKm: Number(l.distanceKm) || 0,
      timeSeconds: Number(l.timeSeconds) || 0,
      paceSeconds: Number(l.paceSeconds) || 0,
    })).filter((l: { distanceKm: number; timeSeconds: number }) => l.distanceKm > 0 && l.timeSeconds > 0) : undefined;

    const rawWarmup = r?.warmup && typeof r.warmup === 'object' ? r.warmup : undefined;
    const warmup = rawWarmup && Number(rawWarmup.distanceKm) > 0 && Number(rawWarmup.timeSeconds) > 0 ? {
      distanceKm: Number(rawWarmup.distanceKm),
      timeSeconds: Number(rawWarmup.timeSeconds),
    } : undefined;

    const rawCooldown = r?.cooldown && typeof r.cooldown === 'object' ? r.cooldown : undefined;
    const cooldown = rawCooldown && Number(rawCooldown.distanceKm) > 0 && Number(rawCooldown.timeSeconds) > 0 ? {
      distanceKm: Number(rawCooldown.distanceKm),
      timeSeconds: Number(rawCooldown.timeSeconds),
    } : undefined;

    const rawAvgCad = Number(r?.avgCadence);
    const avgCadence = !isNaN(rawAvgCad) && rawAvgCad >= 80 && rawAvgCad <= 260 && r?.avgCadence !== '' && r?.avgCadence !== undefined && r?.avgCadence !== null
      ? Math.round(rawAvgCad)
      : undefined;

    const rawMaxCad = Number(r?.maxCadence);
    const maxCadence = !isNaN(rawMaxCad) && rawMaxCad >= 80 && rawMaxCad <= 280 && r?.maxCadence !== '' && r?.maxCadence !== undefined && r?.maxCadence !== null
      ? Math.round(rawMaxCad)
      : undefined;

    const rawAvgWatts = Number(r?.avgWatts);
    const avgWatts = !isNaN(rawAvgWatts) && rawAvgWatts >= 40 && rawAvgWatts <= 1000 && r?.avgWatts !== '' && r?.avgWatts !== undefined && r?.avgWatts !== null
      ? Math.round(rawAvgWatts)
      : undefined;

    const rawGap = Number(r?.gapPaceSeconds);
    const gapPaceSeconds = !isNaN(rawGap) && rawGap >= 120 && rawGap <= 1800 && r?.gapPaceSeconds !== '' && r?.gapPaceSeconds !== undefined && r?.gapPaceSeconds !== null
      ? Math.round(rawGap * 10) / 10
      : undefined;

    valid.push({
      id: r?.id,
      date,
      distance,
      timeSeconds: safeTime,
      paceSeconds: safePace,
      type,
      notes: typeof r?.notes === 'string' && r.notes.trim() ? r.notes.trim() : undefined,
      ...(elevationGain !== undefined ? { elevationGain } : {}),
      ...(temperature !== undefined ? { temperature } : {}),
      ...(weather ? { weather } : {}),
      ...(avgHr !== undefined ? { avgHr } : {}),
      ...(maxHr !== undefined && (avgHr === undefined || maxHr >= avgHr) ? { maxHr } : {}),
      ...(avgCadence !== undefined ? { avgCadence } : {}),
      ...(maxCadence !== undefined && (avgCadence === undefined || maxCadence >= avgCadence) ? { maxCadence } : {}),
      ...(avgWatts !== undefined ? { avgWatts } : {}),
      ...(gapPaceSeconds !== undefined ? { gapPaceSeconds } : {}),
      ...(laps && laps.length > 0 ? { laps } : {}),
      ...(warmup ? { warmup } : {}),
      ...(cooldown ? { cooldown } : {}),
    });
  }

  // Strictly sort chronologically descending (most recent first)
  valid.sort((a, b) => b.date.localeCompare(a.date));
  return valid;
}

function formatDeltaMMSS(seconds: number): string {
  const abs = Math.round(Math.abs(seconds));
  const m = Math.floor(abs / 60);
  const s = abs % 60;
  return m > 0 ? `${m}:${s < 10 ? '0' : ''}${s} min/km` : `${s}s/km`;
}

function parseGoalInfo(goalText: string): {
  targetDistanceKm: number | null;
  targetTimeSec: number | null;
  targetPaceSec: number | null;
  label: string | null;
} {
  if (!goalText || typeof goalText !== 'string') {
    return { targetDistanceKm: null, targetTimeSec: null, targetPaceSec: null, label: null };
  }
  const text = goalText.toLowerCase().replace(',', '.').trim();
  let targetDistanceKm: number | null = null;
  let targetTimeSec: number | null = null;
  let targetPaceSec: number | null = null;

  if (/maratona/.test(text) && !/meia/.test(text)) {
    targetDistanceKm = 42.2;
  } else if (/meia\s*maratona|21(?:\.1)?\s*k\b/.test(text)) {
    targetDistanceKm = 21.1;
  } else {
    const distMatch = text.match(/(\d+(?:\.\d+)?)\s*(?:km|quilometros|quilômetros|k)\b/);
    if (distMatch) {
      const val = parseFloat(distMatch[1]);
      if (val >= 1 && val <= 100) targetDistanceKm = val;
    }
  }

  // Explicit pace written directly (e.g. "pace 4:30", "pace de 4'30\"", "ritmo 4:30")
  const explicitPaceMatch = text.match(/(?:pace|ritmo)(?:\s+de|\s+alvo|\s+m[eé]dio)?\s*(\d{1,2})\s*[:′'’]\s*(\d{2})/);
  if (explicitPaceMatch) {
    const pm = parseInt(explicitPaceMatch[1], 10);
    const ps = parseInt(explicitPaceMatch[2], 10);
    if (ps < 60) {
      const sec = pm * 60 + ps;
      if (sec >= 165 && sec <= 900) {
        targetPaceSec = sec;
        if (targetDistanceKm) targetTimeSec = Math.round(sec * targetDistanceKm);
      }
    }
  }

  // Explicit time: "1h45", "1h 45min", "1h30m", "1:45:00", "36:00", "36 min", "36m", "36'", "em 36"
  if (!targetPaceSec && targetDistanceKm) {
    const hourMinMatch = text.match(/(\d{1,2})\s*h(?:oras?)?\s*(\d{1,2})?\s*(?:min|m|minutos?)?\b/);
    const hmsMatch = text.match(/(\d{1,2}):(\d{2})(?::(\d{2}))?/);
    const minUnitMatch = text.match(/(\d{1,3})\s*(?:min|minutos?|m\b|′|'|’)/);
    const bareSubMatch = text.match(/(?:em|para|sub|abaixo\s+de|menos\s+de)\s*(\d{2,3})(?!\s*(?:sem|mes|m[eê]s|dia|ano|km|k\b|kg|cm|%))/);

    if (hmsMatch) {
      const first = parseInt(hmsMatch[1], 10);
      const second = parseInt(hmsMatch[2], 10);
      const third = hmsMatch[3] ? parseInt(hmsMatch[3], 10) : null;
      if (second < 60 && (third === null || third < 60)) {
        const totalSec = third !== null ? first * 3600 + second * 60 + third : first * 60 + second;
        if (totalSec > 0) targetTimeSec = totalSec;
      }
    } else if (hourMinMatch) {
      const h = parseInt(hourMinMatch[1], 10);
      const m = hourMinMatch[2] ? parseInt(hourMinMatch[2], 10) : 0;
      if (h >= 0 && h <= 12 && m < 60) {
        const totalSec = h * 3600 + m * 60;
        if (totalSec > 0) targetTimeSec = totalSec;
      }
    } else if (minUnitMatch) {
      const mins = parseInt(minUnitMatch[1], 10);
      if (mins > 0 && mins <= 600) targetTimeSec = mins * 60;
    } else if (bareSubMatch) {
      const mins = parseInt(bareSubMatch[1], 10);
      if (mins >= 10 && mins <= 600) targetTimeSec = mins * 60;
    }

    if (targetTimeSec && targetTimeSec > 0) {
      const computedPace = targetTimeSec / targetDistanceKm;
      if (computedPace >= 165 && computedPace <= 900) {
        targetPaceSec = computedPace;
      } else {
        targetTimeSec = null;
      }
    }
  }

  let label: string | null = null;
  if (targetDistanceKm && targetPaceSec && targetTimeSec) {
    label = `${String(targetDistanceKm).replace('.', ',')} km em ${formatTimeHMS(targetTimeSec)} (${formatPaceMinKm(targetPaceSec)})`;
  } else if (targetDistanceKm && targetPaceSec) {
    label = `${String(targetDistanceKm).replace('.', ',')} km a ${formatPaceMinKm(targetPaceSec)}`;
  } else if (targetPaceSec) {
    label = `Pace alvo ${formatPaceMinKm(targetPaceSec)}`;
  } else if (targetDistanceKm) {
    label = `Foco em ${String(targetDistanceKm).replace('.', ',')} km`;
  }

  return { targetDistanceKm, targetTimeSec, targetPaceSec, label };
}

type WeekdayKey = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun';

const WEEKDAY_ORDER: WeekdayKey[] = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];

const DEFAULT_WEEKDAYS_BY_COUNT: Record<number, WeekdayKey[]> = {
  1: ['sat'],
  2: ['tue', 'sat'],
  3: ['tue', 'thu', 'sat'],
  4: ['tue', 'thu', 'sat', 'sun'],
  5: ['mon', 'tue', 'thu', 'sat', 'sun'],
  6: ['mon', 'tue', 'wed', 'thu', 'sat', 'sun'],
  7: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'],
};

const WEEKDAY_LABELS_BY_LANG: Record<'pt-BR' | 'en' | 'es', Record<WeekdayKey, string>> = {
  'pt-BR': {
    mon: 'Segunda-feira',
    tue: 'Terça-feira',
    wed: 'Quarta-feira',
    thu: 'Quinta-feira',
    fri: 'Sexta-feira',
    sat: 'Sábado',
    sun: 'Domingo',
  },
  en: {
    mon: 'Monday',
    tue: 'Tuesday',
    wed: 'Wednesday',
    thu: 'Thursday',
    fri: 'Friday',
    sat: 'Saturday',
    sun: 'Sunday',
  },
  es: {
    mon: 'Lunes',
    tue: 'Martes',
    wed: 'Miércoles',
    thu: 'Jueves',
    fri: 'Viernes',
    sat: 'Sábado',
    sun: 'Domingo',
  },
};

function sanitizeAvailableDays(rawDays: unknown, fallbackCount: unknown): WeekdayKey[] {
  const validSet = new Set<string>(WEEKDAY_ORDER);
  if (Array.isArray(rawDays)) {
    const picked = new Set<WeekdayKey>();
    for (const item of rawDays) {
      if (typeof item === 'string' && validSet.has(item)) {
        picked.add(item as WeekdayKey);
      }
    }
    if (picked.size > 0) {
      return WEEKDAY_ORDER.filter(d => picked.has(d));
    }
  }
  const n = clamp(parseInt(String(fallbackCount || '4'), 10) || 4, 1, 7);
  return [...(DEFAULT_WEEKDAYS_BY_COUNT[n] || DEFAULT_WEEKDAYS_BY_COUNT[4])];
}

function getWeekdayLabels(days: WeekdayKey[], lang: 'pt-BR' | 'en' | 'es' = 'pt-BR'): string[] {
  const map = WEEKDAY_LABELS_BY_LANG[lang] || WEEKDAY_LABELS_BY_LANG['pt-BR'];
  return days.map(d => map[d]);
}

function analyzeBiometricsAndRuns(profile: any, runs: RunRecord[]) {
  const ageNum = clamp(Number(profile.age) || 30, 12, 100);
  const heightCm = clamp(Number(profile.height) || 170, 100, 250);
  const weightNum = clamp(Number(profile.weight) || 70, 30, 250);
  const level: string = profile.level || 'Intermediário';
  const duration: 'weekly' | 'monthly' = profile.duration === 'monthly' ? 'monthly' : 'weekly';
  const availableDays = sanitizeAvailableDays(profile.availableDays, profile.daysPerWeek);
  const daysPerWeek = clamp(availableDays.length, 1, 7);
  const goal: string = profile.goal || 'Evolução geral';

  // Biometrics
  const heightM = heightCm / 100;
  const bmi = round1(weightNum / (heightM * heightM));
  const bmiCategory = getBmiCategory(bmi);
  const tanakaMaxHr = Math.round(208 - 0.7 * ageNum); // Tanaka formula

  // Refine max HR using real recorded HR from runs when available
  let maxHrObserved: number | null = null;
  let maxHrObservedHardEffort: number | null = null;
  let avgHrSum = 0;
  let avgHrCount = 0;
  let hrRunsCount = 0;

  for (const r of runs) {
    const hasAnyHr = r.avgHr !== undefined || r.maxHr !== undefined;
    if (hasAnyHr) hrRunsCount++;
    if (r.avgHr !== undefined) {
      avgHrSum += r.avgHr;
      avgHrCount++;
    }
    if (r.maxHr !== undefined) {
      if (maxHrObserved === null || r.maxHr > maxHrObserved) {
        maxHrObserved = r.maxHr;
      }
      if ((r.type === 'Prova' || r.type === 'Intervalado') && (maxHrObservedHardEffort === null || r.maxHr > maxHrObservedHardEffort)) {
        maxHrObservedHardEffort = r.maxHr;
      }
    }
  }

  const avgHrObserved = avgHrCount > 0 ? Math.round(avgHrSum / avgHrCount) : null;
  let maxHr = tanakaMaxHr;
  let hrSource: 'observed' | 'tanaka' = 'tanaka';

  if (maxHrObserved !== null && maxHrObserved > tanakaMaxHr) {
    maxHr = maxHrObserved;
    hrSource = 'observed';
  } else if (maxHrObservedHardEffort !== null && maxHrObservedHardEffort >= tanakaMaxHr - 20) {
    maxHr = maxHrObservedHardEffort;
    hrSource = 'observed';
  }

  const hrZones: HeartRateZone[] = [
    { zone: 'Z1', label: 'Recuperação', minBpm: Math.round(maxHr * 0.50), maxBpm: Math.round(maxHr * 0.60) },
    { zone: 'Z2', label: 'Aeróbico / Leve', minBpm: Math.round(maxHr * 0.60), maxBpm: Math.round(maxHr * 0.70) },
    { zone: 'Z3', label: 'Ritmo', minBpm: Math.round(maxHr * 0.70), maxBpm: Math.round(maxHr * 0.80) },
    { zone: 'Z4', label: 'Limiar', minBpm: Math.round(maxHr * 0.80), maxBpm: Math.round(maxHr * 0.90) },
    { zone: 'Z5', label: 'VO₂ máx.', minBpm: Math.round(maxHr * 0.90), maxBpm: maxHr },
  ];

  // Safety/recovery multipliers based on age and BMI
  let ageFactor = 1.0;
  let ageFactorNote = 'Recuperação padrão para a faixa etária';
  if (ageNum >= 60) {
    ageFactor = 0.84;
    ageFactorNote = 'Progressão conservadora e maior ênfase em recuperação (60+ anos)';
  } else if (ageNum >= 50) {
    ageFactor = 0.90;
    ageFactorNote = 'Intervalos extras de recuperação articular (50–59 anos)';
  } else if (ageNum >= 35) {
    ageFactor = 0.96;
    ageFactorNote = 'Ajuste leve de recuperação (35–49 anos)';
  }

  let bmiFactor = 1.0;
  if (bmi >= 32) {
    bmiFactor = 0.78;
  } else if (bmi >= 28) {
    bmiFactor = 0.86;
  } else if (bmi >= 25) {
    bmiFactor = 0.94;
  }

  const loadFactor = round1(ageFactor * bmiFactor * 100) / 100;
  const goalInfo = parseGoalInfo(goal);

  // Run History Analysis — uses ALL provided runs (weighted by recency for current fitness)
  const runsAnalyzed = runs.length;
  let totalDistAll = 0;
  let totalTimeAll = 0;
  let totalElevationAll = 0;
  let elevationRunsCount = 0;
  let lapsRunsCount = 0;
  let lapDistSum = 0;
  let lapTimeSum = 0;
  let bestLapPaceSec = Infinity;
  let rainRunsCount = 0;
  let windRunsCount = 0;
  let hotRunsCount = 0;
  let bestPaceSec = Infinity;
  let maxDistance = 0;

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const todayMs = today.getTime();

  // Recency-weighted pace & distance across EVERY run
  let weightedDistSum = 0;
  let weightedTimeSum = 0;
  let weightedCount = 0;
  let weightedAvgDistSum = 0;

  const typeCounts: Record<WorkoutType, number> = {
    Treino: 0,
    Leve: 0,
    Longão: 0,
    Intervalado: 0,
    Ritmo: 0,
    Prova: 0,
    Trail: 0,
  };

  let oldestRunMs: number | null = null;
  let newestRunMs: number | null = null;

  for (const r of runs) {
    totalDistAll += r.distance;
    totalTimeAll += r.timeSeconds;
    if (r.distance > maxDistance) maxDistance = r.distance;
    if (r.paceSeconds >= 120 && r.paceSeconds < bestPaceSec) {
      bestPaceSec = r.paceSeconds;
    }
    typeCounts[r.type] = (typeCounts[r.type] || 0) + 1;

    if (r.elevationGain !== undefined && r.elevationGain > 0) {
      totalElevationAll += r.elevationGain;
      elevationRunsCount++;
    }
    if (r.weather === 'Chuva') rainRunsCount++;
    if (r.weather === 'Vento') windRunsCount++;
    if (r.temperature !== undefined && r.temperature >= 28) hotRunsCount++;

    if (r.laps && r.laps.length > 0) {
      lapsRunsCount++;
      for (const lap of r.laps) {
        lapDistSum += lap.distanceKm;
        lapTimeSum += lap.timeSeconds;
        const lp = lap.paceSeconds > 0 ? lap.paceSeconds : lap.timeSeconds / lap.distanceKm;
        if (lp >= 120 && lp < bestLapPaceSec) bestLapPaceSec = lp;
      }
    }

    const rDate = parseDateLocal(r.date);
    let recencyWeight = 0.7;
    if (rDate) {
      const ms = rDate.getTime();
      if (oldestRunMs === null || ms < oldestRunMs) oldestRunMs = ms;
      if (newestRunMs === null || ms > newestRunMs) newestRunMs = ms;
      const daysAgo = Math.max(0, (todayMs - ms) / 86400000);
      recencyWeight = daysAgo <= 30 ? 1.0 : daysAgo <= 90 ? 0.75 : 0.5;
    }
    weightedDistSum += r.distance * recencyWeight;
    weightedTimeSum += r.timeSeconds * recencyWeight;
    weightedAvgDistSum += r.distance * recencyWeight;
    weightedCount += recencyWeight;
  }

  const avgDistanceRecent = weightedCount > 0 ? weightedAvgDistSum / weightedCount : 0;
  const avgPaceAll = totalDistAll > 0 ? totalTimeAll / totalDistAll : 0;
  const avgPaceWeighted = weightedDistSum > 0 ? weightedTimeSum / weightedDistSum : avgPaceAll;
  const safeBestPace = bestPaceSec === Infinity ? 0 : bestPaceSec;
  const avgElevationPerKm = totalDistAll > 0 ? round1(totalElevationAll / totalDistAll) : 0;
  const observedIntervalPaceSec = lapDistSum > 0 ? lapTimeSum / lapDistSum : (bestLapPaceSec !== Infinity ? bestLapPaceSec : 0);

  // Weekly volume from last 28 days relative to today; if all selected/logged runs are older,
  // compute volume across the actual span of those runs so every run guides load accurately.
  let weeklyVolumeCurrent = 0;
  if (runs.length > 0) {
    const cutoff28 = new Date(today);
    cutoff28.setDate(today.getDate() - 28);
    let dist28 = 0;
    let oldestIn28Ms: number | null = null;
    for (const r of runs) {
      const d = parseDateLocal(r.date);
      if (d && d >= cutoff28) {
        dist28 += r.distance;
        const ms = d.getTime();
        if (oldestIn28Ms === null || ms < oldestIn28Ms) oldestIn28Ms = ms;
      }
    }
    if (dist28 > 0 && oldestIn28Ms !== null) {
      const spanDays = Math.max(1, (todayMs - oldestIn28Ms) / 86400000);
      const weeksCovered = clamp(Math.ceil(spanDays / 7), 1, 4);
      weeklyVolumeCurrent = round1(dist28 / weeksCovered);
    } else if (oldestRunMs !== null && newestRunMs !== null) {
      const spanDays = Math.max(7, (newestRunMs - oldestRunMs) / 86400000 + 1);
      const weeksSpan = Math.max(1, spanDays / 7);
      weeklyVolumeCurrent = round1(totalDistAll / weeksSpan);
    } else {
      weeklyVolumeCurrent = round1(avgDistanceRecent * Math.min(daysPerWeek, Math.max(2, runs.length)));
    }
  }

  // Last intervalado note if present
  const lastIntervalRun = runs.find(r => r.type === 'Intervalado' && r.notes);
  const lastIntervalNote = lastIntervalRun?.notes || null;

  // Current fitness pace derived from ALL logged/selected runs (recency-weighted) OR biometrics/level fallback
  let currentPaceSec: number;
  if (runs.length > 0 && avgPaceWeighted >= 150 && avgPaceWeighted <= 900) {
    currentPaceSec = avgPaceWeighted;
    if (safeBestPace >= 150 && runs.length >= 3 && level !== 'Iniciante') {
      currentPaceSec = avgPaceWeighted * 0.8 + safeBestPace * 0.2;
    }
    // Slight flat-equivalent adjustment when history has heavy elevation gain (D+)
    if (avgElevationPerKm >= 12) {
      const hillCredit = Math.min(18, Math.round((avgElevationPerKm - 8) * 0.6));
      currentPaceSec = Math.max(185, currentPaceSec - hillCredit);
    }
  } else {
    const levelBase = level === 'Avançado' ? 290 : level === 'Intermediário' ? 345 : 405;
    const ageAdj = Math.max(0, ageNum - 35) * 1.5;
    const bmiAdj = Math.max(0, bmi - 23) * 5.0;
    currentPaceSec = levelBase + ageAdj + bmiAdj;
  }
  currentPaceSec = clamp(currentPaceSec, 195, 690);

  // Integrate goal pace directly into training zones (physiologically progressive!)
  const goalPaceSec = goalInfo.targetPaceSec;
  let basePaceSec = currentPaceSec;
  let goalGapSeconds: number | null = null;
  let goalCoachNote: string | null = null;

  let easyPaceSec = currentPaceSec + 38;
  let longPaceSec = currentPaceSec + 45;
  let steadyPaceSec = currentPaceSec + 12;
  let tempoPaceSec = Math.max(185, currentPaceSec - 12);
  let intervalRepPaceSec = Math.max(175, currentPaceSec - (level === 'Avançado' ? 40 : 30));

  if (goalPaceSec) {
    if (runs.length === 0) {
      // No history logged: anchor training directly to the user's explicit goal pace!
      basePaceSec = clamp(goalPaceSec, 175, 720);
      easyPaceSec = basePaceSec + 45;
      longPaceSec = basePaceSec + 55;
      steadyPaceSec = basePaceSec + 22;
      tempoPaceSec = basePaceSec + 4;
      intervalRepPaceSec = Math.max(165, basePaceSec - 15);
      goalCoachNote = `Sem corridas no diário: todos os ritmos foram calculados diretamente para a meta de ${goalInfo.label || formatPaceMinKm(goalPaceSec)} (rodagens leves confortáveis + tiros próximos/abaixo do pace alvo).`;
    } else {
      goalGapSeconds = Math.round(avgPaceWeighted - goalPaceSec);
      if (goalGapSeconds > 0) {
        // Goal is FASTER than logged history: bridge safely while actively training at goal stimulus
        const safeStep = goalGapSeconds <= 15
          ? goalGapSeconds
          : goalGapSeconds <= 45
            ? Math.round(goalGapSeconds * 0.7)
            : Math.min(42, Math.round(goalGapSeconds * 0.55));

        basePaceSec = clamp(avgPaceWeighted - safeStep * 0.65, goalPaceSec, 690);
        // Keep recovery & long runs safe near current aerobic capacity
        easyPaceSec = Math.max(goalPaceSec + 45, avgPaceWeighted + 18);
        longPaceSec = Math.max(goalPaceSec + 55, avgPaceWeighted + 26);
        // Aerobic steady run progresses noticeably toward goal (always faster than easy, slower than tempo)
        steadyPaceSec = clamp(
          avgPaceWeighted - Math.round(safeStep * 0.7),
          goalPaceSec + 12,
          easyPaceSec - 10
        );
        // Tempo / threshold bridges closely to goal pace (always faster than steady)
        const targetTempo = goalGapSeconds <= 18
          ? goalPaceSec + 4
          : avgPaceWeighted - Math.max(18, Math.round(Math.min(goalGapSeconds, 50) * 0.85));
        tempoPaceSec = clamp(targetTempo, goalPaceSec + 4, Math.max(goalPaceSec + 4, steadyPaceSec - 6));
        // Intervals expose the runner to exact goal race pace (or slightly faster when close)
        intervalRepPaceSec = clamp(
          goalGapSeconds <= 35 ? goalPaceSec - 12 : goalPaceSec - 4,
          Math.max(165, avgPaceWeighted - 70),
          Math.max(165, tempoPaceSec - 8)
        );

        if (goalGapSeconds > 45) {
          goalCoachNote = `Meta detectada (${formatPaceMinKm(goalPaceSec)}) é ${formatDeltaMMSS(goalGapSeconds)} mais rápida que seu pace médio no diário (${formatPaceMinKm(avgPaceWeighted)}). Para evoluir com segurança, os leves protegem sua base aeróbica, os treinos de ritmo progridem em direção à meta e os intervalados já trabalham na faixa de ${formatPaceMinKm(intervalRepPaceSec)}.`;
        } else {
          goalCoachNote = `Meta detectada (${formatPaceMinKm(goalPaceSec)}) está a ${formatDeltaMMSS(goalGapSeconds)} do seu pace médio atual (${formatPaceMinKm(avgPaceWeighted)}). Os treinos de ritmo e intervalados foram calibrados para consolidar a velocidade alvo com segurança.`;
        }
      } else {
        // Current history is already at or faster than goal pace
        basePaceSec = clamp(goalPaceSec, 175, 720);
        easyPaceSec = basePaceSec + 42;
        longPaceSec = basePaceSec + 52;
        steadyPaceSec = basePaceSec + 18;
        tempoPaceSec = basePaceSec;
        intervalRepPaceSec = Math.max(165, basePaceSec - 18);
        goalCoachNote = `Seu pace médio no diário (${formatPaceMinKm(avgPaceWeighted)}) já alcança ou supera a meta de ${formatPaceMinKm(goalPaceSec)}. A planilha foca em consistência, sustentação de ritmo e economia de corrida.`;
      }
    }
  }

  // Target weekly volume with controlled progression
  const levelBaseVol = level === 'Avançado' ? 42 : level === 'Intermediário' ? 26 : 16;
  const levelProg = level === 'Avançado' ? 1.09 : level === 'Intermediário' ? 1.07 : 1.05;
  let weeklyVolumeTarget: number;
  if (weeklyVolumeCurrent > 0) {
    const progApplied = 1 + (levelProg - 1) * loadFactor;
    const minSafe = Math.max(10, avgDistanceRecent * daysPerWeek * 0.85);
    const maxSafe = Math.max(weeklyVolumeCurrent * 1.12, minSafe);
    weeklyVolumeTarget = round1(clamp(weeklyVolumeCurrent * progApplied, minSafe, maxSafe));
  } else {
    weeklyVolumeTarget = round1(Math.max(10, levelBaseVol * (daysPerWeek / 4) * loadFactor));
  }

  // Respect goal distance gently (cap longão safely according to loadFactor)
  if (goalInfo.targetDistanceKm && runs.length === 0) {
    const goalHintVol = goalInfo.targetDistanceKm * (goalInfo.targetDistanceKm >= 21 ? 2.1 : 3.0) * loadFactor;
    weeklyVolumeTarget = round1(clamp(Math.max(weeklyVolumeTarget, goalHintVol * 0.7), 12, 75));
  }

  return {
    ageNum,
    heightCm,
    weightNum,
    bmi,
    bmiCategory,
    maxHr,
    hrSource,
    hrRunsCount,
    avgHrObserved,
    maxHrObserved,
    hrZones,
    ageFactor,
    ageFactorNote,
    bmiFactor,
    loadFactor,
    level,
    duration,
    availableDays,
    daysPerWeek,
    goal,
    goalInfo,
    runsAnalyzed,
    recentRuns: runs,
    totalKmAnalyzed: round1(totalDistAll),
    totalElevationAnalyzed: Math.round(totalElevationAll),
    elevationRunsCount,
    avgElevationPerKm,
    lapsRunsCount,
    observedIntervalPaceSec,
    rainRunsCount,
    windRunsCount,
    hotRunsCount,
    avgDistanceRecent: round1(avgDistanceRecent),
    avgPaceAll,
    avgPaceWeighted,
    safeBestPace,
    maxDistance: round1(maxDistance),
    weeklyVolumeCurrent,
    weeklyVolumeTarget,
    typeCounts,
    lastIntervalNote,
    currentPaceSec,
    basePaceSec,
    easyPaceSec,
    longPaceSec,
    steadyPaceSec,
    tempoPaceSec,
    intervalRepPaceSec,
    goalGapSeconds,
    goalCoachNote,
  };
}

function isRunWalkTransition(level: string, goal: string): boolean {
  if (level === 'Transição' || /transi[çc][ãa]o|caminha/i.test(level)) return true;
  return /caminha.*cor|transi[çc][ãa]o|sair da caminhada|come[çc]ar a correr/i.test(goal);
}

function generateTransitionLocalPlan(profile: any, runs: RunRecord[], info: ReturnType<typeof analyzeBiometricsAndRuns>) {
  const { availableDays, duration, goal, bmi, bmiCategory, maxHr, hrZones, runsAnalyzed, ageNum, hrSource } = info;
  const totalWeeks = duration === 'monthly' ? 4 : 1;
  const selectedDays = getWeekdayLabels(availableDays, 'pt-BR');

  // Safe progressive Run-Walk blocks (4-week transition toward continuous 5 km)
  const weekProtocols = [
    { reps: 6, jogMin: 1, walkMin: 2, jogPace: '7:45 min/km', walkPace: '9:30 min/km', avgPace: '9:00 min/km', dist: 3.0 },
    { reps: 6, jogMin: 2, walkMin: 2, jogPace: '7:30 min/km', walkPace: '9:30 min/km', avgPace: '8:35 min/km', dist: 3.5 },
    { reps: 5, jogMin: 3, walkMin: 1.5, jogPace: '7:20 min/km', walkPace: '9:15 min/km', avgPace: '8:10 min/km', dist: 4.0 },
    { reps: 4, jogMin: 5, walkMin: 1, jogPace: '7:10 min/km', walkPace: '9:00 min/km', avgPace: '7:50 min/km', dist: 4.5 },
  ];

  const jointProtection = bmi >= 27;
  const z2 = hrZones[1];
  const z3 = hrZones[2];

  const workouts: {
    day: string;
    type: WorkoutType;
    distance: number;
    targetPace: string;
    description: string;
  }[] = [];

  for (let w = 0; w < totalWeeks; w++) {
    const p = weekProtocols[w];
    for (let i = 0; i < selectedDays.length; i++) {
      const dayLabel = totalWeeks === 4 ? `${selectedDays[i]} (Semana ${w + 1})` : selectedDays[i];
      const isProgressionDay = i === selectedDays.length - 1;
      const isRecoveryDay = i > 0 && i < selectedDays.length - 1 && i % 2 === 1;

      const jogPace = jointProtection && w === 0 ? '8:00 min/km' : p.jogPace;
      const walkPace = jointProtection ? '9:45 min/km' : p.walkPace;
      const sessionDist = round1(
        Math.max(2.5, p.dist + (isProgressionDay ? 0.5 : isRecoveryDay ? -0.3 : 0))
      );

      if (isRecoveryDay) {
        workouts.push({
          day: dayLabel,
          type: 'Leve',
          distance: sessionDist,
          targetPace: '9:15 min/km',
          description: `Aquecimento 5 min de caminhada leve a 10:00 min/km + ${Math.max(4, p.reps - 1)}x (${p.jogMin} min de trote confortável a ${jogPace} + ${p.walkMin + 0.5} min de caminhada de recuperação a ${walkPace}) + 5 min de caminhada de soltura. Mantenha a FC em Z2 (${z2.minBpm}–${z2.maxBpm} bpm) para proteger joelhos e tornozelos.`,
        });
      } else if (isProgressionDay) {
        const extraJog = w === 3 ? ' + desafio final: 10 min de trote contínuo leve se sentir conforto' : '';
        workouts.push({
          day: dayLabel,
          type: 'Treino',
          distance: sessionDist,
          targetPace: p.avgPace,
          description: `Aquecimento 5 min de caminhada firme a 9:30 min/km + ${p.reps + 1}x (${p.jogMin} min de trote leve a ${jogPace} + ${p.walkMin} min de caminhada firme a ${walkPace})${extraJog} + 5 min de caminhada de desaquecimento. Foco em passadas curtas e respiração controlada (Z2–Z3: ${z2.minBpm}–${z3.maxBpm} bpm).`,
        });
      } else {
        workouts.push({
          day: dayLabel,
          type: 'Leve',
          distance: sessionDist,
          targetPace: p.avgPace,
          description: `Aquecimento 5 min de caminhada a 9:45 min/km + ${p.reps}x (${p.jogMin} min de trote leve a ${jogPace} + ${p.walkMin} min de caminhada firme a ${walkPace}) + 5 min de caminhada de soltura. Pare se sentir dor articular aguda.`,
        });
      }
    }
  }

  return {
    title: 'Plano de Transição: Da Caminhada aos 5 km',
    summary: `Método Caminha e Corre (Run-Walk) personalizado para ${ageNum} anos, IMC ${bmi.toFixed(1).replace('.', ',')} (${bmiCategory}) e FC máx. ${maxHr} bpm (${hrSource === 'observed' ? 'medida' : 'estimada'}). A progressão alterna blocos curtos de trote leve (6:45–8:15 min/km) com caminhada ativa (8:30–11:00 min/km) para blindar joelhos e tornozelos${jointProtection ? ' com proteção articular extra' : ''}, mantendo a maior parte do esforço em Z2 (${z2.minBpm}–${z2.maxBpm} bpm) rumo ao objetivo: ${goal}.`,
    workouts,
    analysis: {
      source: 'algorithm' as const,
      usedHistory: runsAnalyzed > 0,
      runsAnalyzed,
      recentRunsCount: info.recentRuns.length,
      totalAvailableRuns: Number(profile?.totalAvailableRuns) > 0 ? Number(profile.totalAvailableRuns) : runsAnalyzed,
      selectionMode: profile?.selectionMode === 'selected' ? ('selected' as const) : ('all' as const),
      totalKmAnalyzed: info.totalKmAnalyzed,
      totalElevationAnalyzed: info.totalElevationAnalyzed,
      avgElevationPerKm: info.avgElevationPerKm,
      lapsRunsCount: info.lapsRunsCount,
      observedIntervalPaceFormatted: info.observedIntervalPaceSec > 0 ? formatPaceMinKm(info.observedIntervalPaceSec) : null,
      avgPaceFormatted: runsAnalyzed > 0 ? formatPaceMinKm(info.avgPaceWeighted) : '-',
      bestPaceFormatted: runsAnalyzed > 0 && info.safeBestPace > 0 ? formatPaceMinKm(info.safeBestPace) : '-',
      weeklyVolumeCurrent: info.weeklyVolumeCurrent,
      weeklyVolumeTarget: round1(workouts.slice(0, selectedDays.length).reduce((acc, w) => acc + w.distance, 0)),
      maxDistance: info.maxDistance,
      bmi,
      bmiCategory,
      maxHr,
      hrSource,
      hrRunsCount: info.hrRunsCount,
      avgHrObserved: info.avgHrObserved,
      maxHrObserved: info.maxHrObserved,
      hrZones,
      paceZones: buildPaceZones(510),
      loadFactorPercent: Math.round(info.loadFactor * 100),
      ageFactorNote: info.ageFactorNote,
      detectedGoal: 'Transição Caminhada → 5 km',
      goalDistanceKm: 5,
      goalPaceFormatted: '7:15 min/km',
      trainingBasePaceFormatted: '8:30 min/km',
      goalGapSeconds: info.goalGapSeconds,
      goalCoachNote: 'Evolua no seu ritmo: mantenha a respiração confortável durante o trote e respeite os dias de descanso entre sessões.',
    },
  };
}

function generateLocalPlan(profile: any, runs: RunRecord[]) {
  const info = analyzeBiometricsAndRuns(profile, runs);
  if (isRunWalkTransition(info.level, info.goal)) {
    return generateTransitionLocalPlan(profile, runs, info);
  }
  const {
    ageNum,
    bmi,
    bmiCategory,
    loadFactor,
    maxHr,
    hrSource,
    hrRunsCount,
    avgHrObserved,
    maxHrObserved,
    hrZones,
    heightCm,
    weightNum,
    level,
    goal,
    duration,
    daysPerWeek,
    runsAnalyzed,
    avgPaceWeighted,
    safeBestPace,
    maxDistance,
    weeklyVolumeCurrent,
    weeklyVolumeTarget,
    easyPaceSec,
    steadyPaceSec,
    tempoPaceSec,
    intervalRepPaceSec,
    longPaceSec,
    basePaceSec,
    ageFactorNote,
    lastIntervalNote,
    goalInfo,
    goalGapSeconds,
    goalCoachNote,
  } = info;

  const selectedDays = getWeekdayLabels(info.availableDays, 'pt-BR');

  const totalWeeks = duration === 'monthly' ? 4 : 1;
  // Classic 3:1 periodization when monthly
  const weekMultipliers = totalWeeks === 4 ? [0.92, 1.0, 1.08, 0.80] : [1.0];
  const weekThemes = totalWeeks === 4
    ? ['Adaptação', 'Construção', 'Pico', 'Regenerativa']
    : [''];
  // Gentle weekly pace progression across a 4-week block toward target pace
  const weekPaceOffsets = totalWeeks === 4 ? [6, 3, 0, 8] : [0];

  const workouts: {
    day: string;
    type: WorkoutType;
    distance: number;
    targetPace: string;
    description: string;
  }[] = [];

  for (let w = 0; w < totalWeeks; w++) {
    const mult = weekMultipliers[w];
    const weekVol = weeklyVolumeTarget * mult;
    const isDeload = totalWeeks === 4 && w === 3;
    const weekPaceAdj = weekPaceOffsets[w];

    // Distribute volume per day proportionally
    const longShare = daysPerWeek >= 4 ? 0.34 : 0.40;
    const remShare = (1 - longShare) / Math.max(1, daysPerWeek - 1);

    const targetDistFallback = goalInfo.targetDistanceKm
      ? clamp(goalInfo.targetDistanceKm * (goalInfo.targetDistanceKm >= 21 ? 0.85 : 1.0), 6, 24)
      : 12;
    const maxSafeLong = runsAnalyzed > 0
      ? Math.max(goalInfo.targetDistanceKm && goalInfo.targetDistanceKm <= 12 ? goalInfo.targetDistanceKm : 6, maxDistance * (isDeload ? 0.95 : 1.15) * (loadFactor < 0.9 ? 0.95 : 1.0))
      : Math.max(5, targetDistFallback * loadFactor);

    const wEasySec = easyPaceSec + (isDeload ? 6 : 0);
    const wLongSec = longPaceSec + (isDeload ? 6 : 0);
    const wSteadySec = steadyPaceSec + weekPaceAdj;
    const wTempoSec = Math.max(175, tempoPaceSec + weekPaceAdj);
    const wIntervalRepSec = Math.max(165, intervalRepPaceSec + Math.round(weekPaceAdj * 0.5));
    // Session average for interval workout accounts for warm-up, jog recoveries, and cool-down
    const wIntervalAvgSec = Math.round(wIntervalRepSec * 0.5 + wEasySec * 0.5);

    const easyPace = formatPaceMinKm(wEasySec);
    const steadyPace = formatPaceMinKm(wSteadySec);
    const tempoPace = formatPaceMinKm(wTempoSec);
    const intervalPace = formatPaceMinKm(wIntervalRepSec);
    const longPace = formatPaceMinKm(wLongSec);
    const z2 = hrZones[1];
    const z3 = hrZones[2];
    const z4 = hrZones[3];
    const z5 = hrZones[4];

    for (let i = 0; i < daysPerWeek; i++) {
      const dayLabel = totalWeeks === 4
        ? `Sem ${w + 1} (${weekThemes[w]}) • ${selectedDays[i]}`
        : selectedDays[i];

      let type: WorkoutType = 'Treino';
      let dist = round1(Math.max(3, weekVol * remShare));
      let paceSec = wSteadySec;
      let description = '';

      if (daysPerWeek === 1) {
        type = 'Longão';
        dist = round1(clamp(weekVol, 4, maxSafeLong));
        paceSec = wLongSec;
        description = `Corrida única semanal em ritmo confortável (${longPace}, Z2: ${z2.minBpm}–${z2.maxBpm} bpm) para manter sua base aeróbica e consistência.`;
      } else if (i === 0) {
        type = 'Leve';
        dist = round1(Math.max(3, weekVol * remShare * 0.9));
        paceSec = wEasySec;
        description = `Aquecimento 5 min caminhando + corrida leve contínua (${easyPace}, Z2: ${z2.minBpm}–${z2.maxBpm} bpm) para construir base aeróbica e soltar a musculatura.`;
      } else if (i === daysPerWeek - 1) {
        type = 'Longão';
        dist = round1(clamp(weekVol * longShare, 4, maxSafeLong));
        paceSec = wLongSec;
        const terrainTip = info.avgElevationPerKm >= 12 ? ' Em subidas, controle pela FC e reduza a passada.' : '';
        const heatTip = info.hotRunsCount >= 2 ? ' Como você costuma treinar no calor, reforce hidratação/eletrólitos.' : '';
        description = `Corrida longa progressiva em ritmo confortável (${longPace}, Z2: ${z2.minBpm}–${z2.maxBpm} bpm). ${bmi >= 28 ? 'Por proteção articular (IMC), mantenha passadas curtas e hidrate-se bem.' : 'Foco em cadência constante e hidratação a cada 3–4 km.'}${terrainTip}${heatTip}`;
      } else if (i === 1 && !isDeload) {
        type = 'Intervalado';
        dist = round1(Math.max(3.5, weekVol * remShare * 0.95));
        const reps = level === 'Avançado' ? (w === 2 ? 8 : 6) : level === 'Intermediário' ? (w === 2 ? 6 : 5) : 4;
        const repDist = level === 'Avançado' ? '600m' : '400m';
        paceSec = wIntervalAvgSec;
        const goalNote = goalInfo.targetPaceSec ? ` (foco na meta de ${formatPaceMinKm(goalInfo.targetPaceSec)})` : '';
        description = `1,2 km aquecimento leve + ${reps} tiros de ${repDist} em ${intervalPace}${goalNote} (Z5: ${z5.minBpm}–${z5.maxBpm} bpm) com 90s de trote/caminhada leve + 1 km desaquecimento.${lastIntervalNote ? ' Ajustado considerando suas notas anteriores de intervalado.' : ''} Pace alvo ao lado é a média total da sessão.`;
      } else if (i === 2 && daysPerWeek >= 4 && !isDeload) {
        type = 'Ritmo';
        dist = round1(Math.max(4, weekVol * remShare * 1.05));
        const blockKm = round1(Math.max(2, dist - 2));
        paceSec = wTempoSec;
        const goalHint = goalInfo.targetDistanceKm && goalInfo.targetPaceSec
          ? ` para sustentar o ritmo dos ${String(goalInfo.targetDistanceKm).replace('.', ',')} km`
          : ' na prova';
        description = `1 km leve + ${String(blockKm).replace('.', ',')} km sustentados em ritmo forte/limiar (${tempoPace}, Z4: ${z4.minBpm}–${z4.maxBpm} bpm) + 1 km soltura. Excelente${goalHint}.`;
      } else {
        type = isDeload ? 'Leve' : 'Treino';
        paceSec = isDeload ? wEasySec + 4 : wSteadySec;
        description = isDeload
          ? `Semana regenerativa: trote bem leve (${easyPace}, Z2 até ${z2.maxBpm} bpm) para consolidar adaptações musculares e articulares.`
          : `Corrida aeróbica contínua (${steadyPace}, Z3: ${z3.minBpm}–${z3.maxBpm} bpm) com foco em postura ereta e cadência estável. Nos últimos 500m, solte o ritmo gradualmente.`;
      }

      workouts.push({
        day: dayLabel,
        type,
        distance: dist,
        targetPace: formatPaceMinKm(paceSec),
        description,
      });
    }
  }

  const selectionMode: 'all' | 'selected' = profile?.selectionMode === 'selected' ? 'selected' : 'all';
  const totalAvailableRuns = Number(profile?.totalAvailableRuns) > 0 ? Number(profile.totalAvailableRuns) : runsAnalyzed;

  const selectionLabel =
    selectionMode === 'selected'
      ? `Seleção personalizada (${runsAnalyzed} de ${totalAvailableRuns} corridas • ${info.totalKmAnalyzed.toFixed(1).replace('.', ',')} km)`
      : `Histórico completo (${runsAnalyzed} ${runsAnalyzed === 1 ? 'corrida' : 'corridas'} • ${info.totalKmAnalyzed.toFixed(1).replace('.', ',')} km)`;

  const historyFragment = runsAnalyzed > 0
    ? `${selectionLabel}: pace médio ponderado ${formatPaceMinKm(avgPaceWeighted)}, melhor pace ${formatPaceMinKm(safeBestPace)}, maior distância ${maxDistance.toFixed(1).replace('.', ',')} km e volume estimado ${weeklyVolumeCurrent.toFixed(1).replace('.', ',')} km/sem → alvo ${weeklyVolumeTarget.toFixed(1).replace('.', ',')} km/sem.`
    : `Nenhuma corrida selecionada no diário: volume inicial estimado pela sua biometria e nível (${level}).`;

  const hrFragment = hrRunsCount > 0
    ? ` Zonas cardíacas refinadas com ${hrRunsCount} ${hrRunsCount === 1 ? 'treino com FC' : 'treinos com FC'} (FC máx. ${maxHr} bpm ${hrSource === 'observed' ? 'medida' : 'Tanaka'}${avgHrObserved ? `, FC média geral ${avgHrObserved} bpm` : ''}).`
    : '';

  const terrainFragment = info.totalElevationAnalyzed > 0
    ? ` Altimetria acumulada analisada: ${info.totalElevationAnalyzed} m D+ (${info.avgElevationPerKm.toFixed(1).replace('.', ',')} m/km${info.avgElevationPerKm >= 12 ? ' — ritmo ajustado para compensar subidas' : ''}).`
    : '';

  const lapsFragment = info.lapsRunsCount > 0 && info.observedIntervalPaceSec > 0
    ? ` ${info.lapsRunsCount} ${info.lapsRunsCount === 1 ? 'treino de tiros considerado' : 'treinos de tiros considerados'} (média dos tiros: ${formatPaceMinKm(info.observedIntervalPaceSec)}).`
    : '';

  const goalFragment = goalCoachNote ? ` ${goalCoachNote}` : '';

  const analysis: PlanAnalysis = {
    source: 'algorithm',
    usedHistory: runsAnalyzed > 0,
    runsAnalyzed,
    recentRunsCount: info.recentRuns.length,
    totalAvailableRuns,
    selectionMode,
    totalKmAnalyzed: info.totalKmAnalyzed,
    totalElevationAnalyzed: info.totalElevationAnalyzed,
    avgElevationPerKm: info.avgElevationPerKm,
    lapsRunsCount: info.lapsRunsCount,
    observedIntervalPaceFormatted: info.observedIntervalPaceSec > 0 ? formatPaceMinKm(info.observedIntervalPaceSec) : null,
    avgPaceFormatted: runsAnalyzed > 0 ? formatPaceMinKm(avgPaceWeighted) : '-',
    bestPaceFormatted: runsAnalyzed > 0 && safeBestPace > 0 ? formatPaceMinKm(safeBestPace) : '-',
    weeklyVolumeCurrent,
    weeklyVolumeTarget,
    maxDistance,
    bmi,
    bmiCategory,
    maxHr,
    hrSource,
    hrRunsCount,
    avgHrObserved,
    maxHrObserved,
    hrZones,
    paceZones: buildPaceZones(basePaceSec),
    loadFactorPercent: Math.round(loadFactor * 100),
    ageFactorNote,
    detectedGoal: goalInfo.label,
    goalDistanceKm: goalInfo.targetDistanceKm,
    goalPaceFormatted: goalInfo.targetPaceSec ? formatPaceMinKm(goalInfo.targetPaceSec) : null,
    trainingBasePaceFormatted: formatPaceMinKm(basePaceSec),
    goalGapSeconds,
    goalCoachNote,
  };

  return {
    title: `Plano ${duration === 'monthly' ? 'Mensal (4 Semanas)' : 'Semanal'} — ${goal}`,
    summary: `Biometria: ${ageNum} anos (FC máx. ${maxHr} bpm ${hrSource === 'observed' ? 'medida' : 'estimada'}), ${heightCm} cm, ${weightNum} kg (IMC ${bmi.toFixed(1).replace('.', ',')} — ${bmiCategory}, fator de carga ${Math.round(loadFactor * 100)}%). ${historyFragment}${hrFragment}${terrainFragment}${lapsFragment}${goalFragment} ${ageFactorNote}.`,
    workouts,
    analysis,
  };
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);

  // Redirecionamento permanente (301) de qualquer domínio ai.studio (ex: corridas-de-ruas.ai.studio) para o domínio oficial
  app.use((req, res, next) => {
    const rawHost = String(req.headers['x-forwarded-host'] || req.headers.host || '')
      .split(',')[0]
      .trim()
      .toLowerCase()
      .replace(/:\d+$/, '');

    if (rawHost === 'ai.studio' || rawHost.endsWith('.ai.studio')) {
      const safePath = '/' + String(req.originalUrl || '/').replace(/^[\\/]+/, '');
      try {
        const target = new URL(safePath, 'https://corridas-de-rua.app');
        if (target.origin === 'https://corridas-de-rua.app') {
          return res.redirect(301, target.toString());
        }
      } catch {
        return res.redirect(301, 'https://corridas-de-rua.app/');
      }
    }
    return next();
  });

  app.use(cookieParser());
  app.use(express.json({ limit: '2mb' }));
  app.get('/api/health', (_req, res) => {
    res.status(200).json({ ok: true, uptime: Math.round(process.uptime()) });
  });

  registerStravaRoutes(app);
  registerTelemetryAndSyncRoutes(app);
  registerPushRoutes(app);
  registerCloudRunsRoutes(app);
  registerFeedRoutes(app);
  registerProfileRoutes(app);
  registerSocialRoutes(app);
  registerLocalAuthRoutes(app);
  registerSponsorMetricsRoutes(app);
  registerWorkoutFocusPlanRoutes(app);
  registerSportsRoutes(app);

  let aiClient: GoogleGenAI | null = null;
  let aiClientKey = '';
  const getAiClient = (key: string): GoogleGenAI => {
    if (!aiClient || aiClientKey !== key) {
      aiClient = new GoogleGenAI({
        apiKey: key,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });
      aiClientKey = key;
    }
    return aiClient;
  };

  function isSameOriginMutation(req: express.Request): boolean {
    const secFetchSite = String(req.headers['sec-fetch-site'] || '').toLowerCase();
    if (secFetchSite === 'cross-site') return false;

    const originHeader = req.headers.origin;
    if (!originHeader || typeof originHeader !== 'string') return true;

    let originHost = '';
    try {
      originHost = new URL(originHeader).host.toLowerCase();
    } catch {
      return false;
    }

    const forwardedHost = String(req.headers['x-forwarded-host'] || '')
      .split(',')[0]
      .trim()
      .toLowerCase();
    const host = String(req.headers.host || '').trim().toLowerCase();
    if (originHost && (originHost === forwardedHost || originHost === host)) {
      return true;
    }

    const appUrl = process.env['APP_URL']?.trim();
    if (appUrl) {
      try {
        if (new URL(originHeader).origin === new URL(appUrl).origin) return true;
      } catch {
        // ignore invalid APP_URL
      }
    }

    const redirectUri = process.env['STRAVA_REDIRECT_URI']?.trim();
    if (redirectUri) {
      try {
        if (new URL(originHeader).origin === new URL(redirectUri).origin) return true;
      } catch {
        // ignore invalid STRAVA_REDIRECT_URI
      }
    }

    return false;
  }

  app.post('/api/generate-plan', async (req, res) => {
    if (!isSameOriginMutation(req)) {
      return res.status(403).json({ error: 'Origem não autorizada.' });
    }
    try {
      const { age, height, weight, level, goal, duration, daysPerWeek, runs: rawRuns } = req.body;

      if (!age || !height || !weight || !goal) {
        return res.status(400).json({ error: 'Idade, altura, peso e objetivo são obrigatórios.' });
      }

      const sortedRuns = sanitizeAndSortRuns(rawRuns);
      const selectionMode: 'all' | 'selected' = req.body?.selectionMode === 'selected' ? 'selected' : 'all';
      const totalAvailableRuns = Number(req.body?.totalAvailableRuns) > 0 ? Number(req.body.totalAvailableRuns) : sortedRuns.length;
      const info = analyzeBiometricsAndRuns(req.body, sortedRuns);
      const recentCalibration = buildRecentHistoryCalibration(sortedRuns);

      let runsSummary = 'Nenhum treino anterior cadastrado (corredor iniciando histórico).';
      if (sortedRuns.length > 0) {
        const typeDist = Object.entries(info.typeCounts)
          .filter(([, count]) => count > 0)
          .map(([t, count]) => `${t}: ${count}`)
          .join(', ');

        // Include ALL runs up to 60 in detail; for larger histories, send stats of ALL + 35 most recent + key highlights (fastest, longest, intervals, races)
        let runsToDetail: RunRecord[] = sortedRuns;
        let detailLabel = `Todas as ${sortedRuns.length} corridas detalhadas`;
        if (sortedRuns.length > 60) {
          const picked = new Map<string, RunRecord>();
          sortedRuns.slice(0, 35).forEach((r, i) => picked.set(r.id || `r-${i}`, r));
          const fastest = [...sortedRuns].sort((a, b) => a.paceSeconds - b.paceSeconds).slice(0, 5);
          const longest = [...sortedRuns].sort((a, b) => b.distance - a.distance).slice(0, 5);
          const intervalsAndRaces = sortedRuns.filter(r => r.type === 'Intervalado' || r.type === 'Prova').slice(0, 10);
          [...fastest, ...longest, ...intervalsAndRaces].forEach((r, i) => picked.set(r.id || `h-${i}-${r.date}`, r));
          runsToDetail = Array.from(picked.values()).sort((a, b) => b.date.localeCompare(a.date));
          detailLabel = `${runsToDetail.length} corridas representativas detalhadas (mais recentes, mais rápidas, mais longas, provas e tiros) — estatísticas acima cobrem TODAS as ${sortedRuns.length}`;
        }

        runsSummary =
          `Origem dos dados: ${selectionMode === 'selected' ? `SELEÇÃO DO USUÁRIO (${sortedRuns.length} de ${totalAvailableRuns} corridas)` : `HISTÓRICO COMPLETO (${sortedRuns.length} corridas)`}\n` +
          `Resumo estatístico (100% das ${sortedRuns.length} corridas fornecidas): ` +
          `Volume total: ${info.totalKmAnalyzed} km | ` +
          `Pace médio ponderado (recentes c/ maior peso): ${formatPaceMinKm(info.avgPaceWeighted)} | ` +
          `Pace médio geral: ${formatPaceMinKm(info.avgPaceAll)} | ` +
          `Melhor pace: ${formatPaceMinKm(info.safeBestPace)} | ` +
          `Maior distância: ${info.maxDistance} km | ` +
          `Volume médio semanal: ${info.weeklyVolumeCurrent} km/sem | ` +
          `Distribuição por tipo: ${typeDist || '-'}` +
          `${info.totalElevationAnalyzed > 0 ? ` | Altimetria total D+: ${info.totalElevationAnalyzed} m (${info.avgElevationPerKm} m/km)` : ''}` +
          `${info.lapsRunsCount > 0 ? ` | Treinos de tiros/voltas: ${info.lapsRunsCount}${info.observedIntervalPaceSec > 0 ? ` (média tiros ${formatPaceMinKm(info.observedIntervalPaceSec)})` : ''}` : ''}` +
          `${info.rainRunsCount || info.windRunsCount || info.hotRunsCount ? ` | Condições: chuva ${info.rainRunsCount}, vento ${info.windRunsCount}, calor≥28°C ${info.hotRunsCount}` : ''}\n` +
          `${detailLabel}:\n` +
          runsToDetail
            .map(
              (r) =>
                `- ${r.date} | ${r.distance} km | Tempo: ${formatTimeHMS(r.timeSeconds)} | Pace: ${formatPaceMinKm(r.paceSeconds)} | Tipo: ${r.type}${
                  r.elevationGain ? ` | D+: ${r.elevationGain}m` : ''
                }${r.avgHr || r.maxHr ? ` | FC: ${r.avgHr ?? '-'} / máx ${r.maxHr ?? '-'} bpm` : ''}${
                  r.weather || r.temperature !== undefined ? ` | Clima: ${r.weather ?? '-'}${r.temperature !== undefined ? ` ${r.temperature}°C` : ''}` : ''
                }${r.laps && r.laps.length > 0 ? ` | ${r.laps.length} voltas/tiros` : ''}${
                  r.warmup ? ` | Aquec: ${r.warmup.distanceKm}km` : ''
                }${r.cooldown ? ` | Desacel: ${r.cooldown.distanceKm}km` : ''}${
                  r.notes ? ` | Obs: ${r.notes}` : ''
                }`
            )
            .join('\n');
      }

      const rawLang = typeof req.body?.language === 'string' ? req.body.language.toLowerCase() : 'pt-br';
      const userLanguage: 'pt-BR' | 'en' | 'es' = rawLang.startsWith('en')
        ? 'en'
        : rawLang.startsWith('es')
          ? 'es'
          : 'pt-BR';
      const languageLabel =
        userLanguage === 'en' ? 'English (en)' : userLanguage === 'es' ? 'Spanish (es)' : 'Brazilian Portuguese (pt-BR)';
      const languageDirective = `CRITICAL LANGUAGE REQUIREMENT: Write "title", "summary", every workout's "day" label (weekday name), and every workout's "description" strictly in ${languageLabel}. Keep the JSON field "type" strictly as one of the exact internal enum keys: "Treino", "Leve", "Longão", "Intervalado", "Ritmo", "Prova".`;

      const apiKey = process.env.GEMINI_API_KEY;
      const hasValidKey = Boolean(apiKey && apiKey !== 'MY_GEMINI_API_KEY' && apiKey.startsWith('AIza'));

      if (hasValidKey) {
        try {
          const zonesText = info.hrZones.map(z => `${z.zone} (${z.label}): ${z.minBpm}–${z.maxBpm} bpm`).join(' | ');
          const availableDayLabels = getWeekdayLabels(info.availableDays, userLanguage);
          const availableDaysText = availableDayLabels.join(', ');
          const transitionMode = isRunWalkTransition(info.level, info.goal);
          const prompt = transitionMode
            ? `
Você é um treinador de corrida de rua e fisiologista do esporte especialista em iniciação esportiva e transição segura da caminhada para a corrida de rua.
${languageDirective}

Sua missão é gerar um plano de treinamento inteligente e personalizado em ${languageLabel} para um usuário que faz caminhada e deseja evoluir de forma progressiva até conseguir correr 5 km de forma contínua.

### DADOS DO PERFIL DO ATLETA:
- Idade: ${info.ageNum} anos
- Altura: ${info.heightCm} cm
- Peso: ${info.weightNum} kg (IMC: ${info.bmi} - ${info.bmiCategory})
- Nível Atual: Iniciante / Transição (Caminhada para Corrida)
- Dias da semana disponíveis para treino (${info.daysPerWeek} dias): ${availableDaysText}
- Tipo de Planilha: ${info.duration === 'monthly' ? 'Mensal (4 semanas — gere exatamente ' + info.daysPerWeek * 4 + ' treinos, usando SOMENTE os dias disponíveis em cada semana)' : 'Semanal (7 dias — gere exatamente ' + info.daysPerWeek + ' treinos, um em cada dia disponível)'}
- Objetivo Declarado: ${info.goal}
- Frequência Cardíaca Máxima Estimada/Observada: ${info.maxHr} bpm (${info.hrSource === 'observed' ? 'medida nos treinos' : 'estimada Tanaka'})
- Zonas de esforço cardíaco: ${zonesText}

${sortedRuns.length > 0 ? `### HISTÓRICO RECENTE DO ATLETA:\n${runsSummary}\n` : ''}
### DIRETRIZES DE PRESCRIÇÃO E METODOLOGIA (Caminha e Corre / Run-Walk):
1. **Método Intermitente:** Cada sessão deve estruturar claramente os blocos de aquecimento (caminhada), as repetições do protocolo (ex: caminhar X minutos + correr/trotar Y minutos) e o desaquecimento.
2. **Segurança Articular:** Para iniciantes e perfis de transição, prescreva ritmos leves/confortáveis para evitar sobrecarga em joelhos e tornozelos.
3. **Paces Recomendados para Transição:**
   - Caminhada de recuperação/aquecimento: entre 8:30 min/km e 11:00 min/km.
   - Trote / Corrida leve de adaptação: entre 6:45 min/km e 8:15 min/km.
4. **Tipos de Treino Permitidos:** O campo "type" de cada treino DEVE ser estritamente "Leve" ou "Treino".
5. **Formatação do Dia (OBRIGATÓRIO):** Agende treinos EXCLUSIVAMENTE nos dias disponíveis informados (${availableDaysText}). Nunca coloque treino em um dia da semana que não esteja nessa lista. Escreva o dia no idioma ${languageLabel} (se mensal, indique a semana correspondente, ex: Sem 1 • ${availableDayLabels[0]}).

### FORMATO DE SAÍDA (Apenas JSON válido sem marcação markdown adicional):
{
  "title": "Plano de Transição: Da Caminhada aos 5 km",
  "summary": "Resumo motivacional detalhando a estratégia de progressão dos blocos de caminhada e trote, mencionando o IMC e os cuidados com a frequência cardíaca.",
  "workouts": [
    {
      "day": "Terça-feira",
      "type": "Leve",
      "distance": 3.5,
      "targetPace": "8:30 min/km",
      "description": "Aquecimento 5 min de caminhada + 6x (2 min de trote leve a 7:15 min/km + 2 min de caminhada firme a 9:30 min/km) + 5 min de caminhada de soltura."
    }
  ]
}
`
            : `
Atue como um treinador profissional de corrida de rua de elite e fisiologista do esporte.
${languageDirective}
Analise obrigatoriamente TANTO os dados biométricos/perfil QUANTO o histórico real de treinos cadastrados para criar uma planilha de treinamento personalizada em ${languageLabel}.

Perfil e Biometria:
- Idade: ${info.ageNum} anos (FC máx. ${info.hrSource === 'observed' ? 'medida nos treinos' : 'estimada Tanaka'}: ${info.maxHr} bpm${info.avgHrObserved ? `, FC média observada: ${info.avgHrObserved} bpm` : ''})
- Zonas de esforço cardíaco: ${zonesText}
- Altura: ${info.heightCm} cm
- Peso: ${info.weightNum} kg
- IMC calculado: ${info.bmi} (${info.bmiCategory}) — fator de proteção/carga sugerido: ${Math.round(info.loadFactor * 100)}%
- Nível atual: ${info.level}
- Objetivo: ${info.goal}${info.goalInfo.label ? ` (Meta detectada: ${info.goalInfo.label})` : ''}
- Referência de paces calculados pela fisiologia: Leve ${formatPaceMinKm(info.easyPaceSec)} | Contínuo ${formatPaceMinKm(info.steadyPaceSec)} | Ritmo/Limiar ${formatPaceMinKm(info.tempoPaceSec)} | Tiros intervalados ${formatPaceMinKm(info.intervalRepPaceSec)} | Longão ${formatPaceMinKm(info.longPaceSec)}
- Duração da planilha: ${info.duration === 'monthly' ? 'Mensal (4 semanas completas com periodização 3:1 — gere exatamente ' + info.daysPerWeek * 4 + ' treinos, usando SOMENTE os dias disponíveis em cada semana)' : 'Semanal (7 dias — gere exatamente ' + info.daysPerWeek + ' treinos, um para cada dia disponível)'}
- Dias da semana disponíveis para treino (${info.daysPerWeek} dias): ${availableDaysText} (NÃO agende treinos em outros dias da semana)

${recentCalibration.promptBlock}

Histórico de Treinos Registrados (${selectionMode === 'selected' ? 'Seleção Personalizada' : 'Todas as Corridas'}):
${runsSummary}

Instruções obrigatórias:
1. Utilize TODAS as estatísticas fornecidas (volume total, resumo de 30 e 60 dias, altimetria D+, treinos de tiros/voltas, clima, FC observada e notas) junto da biometria (idade, IMC, proteção articular) e do pace alvo da meta do usuário. Se houver diferença grande entre o pace atual e o pace da meta, explique no resumo como os treinos leves protegem a base e os treinos de ritmo/intervalados aproximam o corredor da meta com segurança.
2. Se houver altimetria relevante (D+ elevado), considere o esforço em subidas ao calibrar ritmos e inclua orientações práticas de cadência/força. Se houver treinos de tiros/voltas anteriores, use o ritmo médio dos tiros como referência para prescrever os intervalados.
3. Nunca prescreva salto brusco de volume em relação ao volume semanal atual (${info.weeklyVolumeCurrent} km/sem · média 30d: ${recentCalibration.weeklyAvgKm30d} km/sem) e respeite a faixa etária (${info.ageNum} anos) e IMC (${info.bmi}).
4. Use SEMPRE o formato de pace "M:SS min/km" (ex: "5:45 min/km").
5. O campo "type" deve ser exatamente um de: "Treino", "Leve", "Longão", "Intervalado", "Ritmo", "Prova".
6. Em treinos intervalados, detalhe aquecimento, repetições, pace dos tiros, recuperação e desaquecimento.
7. Retorne APENAS JSON válido com a estrutura:
{
  "title": "Título motivador da planilha",
  "summary": "Resumo executivo citando explicitamente a análise biométrica (idade, IMC, FC máx.), o histórico real dos últimos 30–60 dias e a meta de pace/distância.",
  "workouts": [
    {
      "day": "Terça-feira",
      "type": "Leve",
      "distance": 5.0,
      "targetPace": "5:45 min/km",
      "description": "Descrição detalhada do treino."
    }
  ]
}
`;

          const interaction = await getAiClient(apiKey!).interactions.create({
            model: 'gemini-helium',
            input: prompt,
            system_instruction: transitionMode
              ? `You are a certified running coach and sports physiologist specializing in safe walk-to-run progression. ${languageDirective} Respond strictly with valid JSON.`
              : `You are an elite running coach specializing in exercise physiology and data-driven training plans. ${languageDirective} Respond strictly with valid JSON.`,
            store: false,
            response_format: {
              type: 'text',
              mime_type: 'application/json',
            },
          });

          const jsonText = interaction.output_text?.trim() || '{}';
          const cleanedJson = jsonText.replace(/^```json\s*/i, '').replace(/^```\s*/, '').replace(/\s*```$/, '');
          const planData = JSON.parse(cleanedJson);

          if (planData && Array.isArray(planData.workouts) && planData.workouts.length > 0) {
            if (transitionMode) {
              planData.workouts = planData.workouts.map((w: any) => ({
                ...w,
                type: w?.type === 'Treino' ? 'Treino' : 'Leve',
                description: typeof w?.description === 'string'
                  ? w.description.replace(/\s+@\s+/g, ' a ')
                  : w?.description,
              }));
            }
            const analysis: PlanAnalysis = {
              source: 'gemini',
              usedHistory: sortedRuns.length > 0,
              runsAnalyzed: sortedRuns.length,
              recentRunsCount: info.recentRuns.length,
              totalAvailableRuns,
              selectionMode,
              totalKmAnalyzed: info.totalKmAnalyzed,
              totalElevationAnalyzed: info.totalElevationAnalyzed,
              avgElevationPerKm: info.avgElevationPerKm,
              lapsRunsCount: info.lapsRunsCount,
              observedIntervalPaceFormatted: info.observedIntervalPaceSec > 0 ? formatPaceMinKm(info.observedIntervalPaceSec) : null,
              avgPaceFormatted: sortedRuns.length > 0 ? formatPaceMinKm(info.avgPaceWeighted) : '-',
              bestPaceFormatted: sortedRuns.length > 0 && info.safeBestPace > 0 ? formatPaceMinKm(info.safeBestPace) : '-',
              weeklyVolumeCurrent: info.weeklyVolumeCurrent,
              weeklyVolumeTarget: info.weeklyVolumeTarget,
              maxDistance: info.maxDistance,
              bmi: info.bmi,
              bmiCategory: info.bmiCategory,
              maxHr: info.maxHr,
              hrSource: info.hrSource,
              hrRunsCount: info.hrRunsCount,
              avgHrObserved: info.avgHrObserved,
              maxHrObserved: info.maxHrObserved,
              hrZones: info.hrZones,
              paceZones: buildPaceZones(info.basePaceSec),
              loadFactorPercent: Math.round(info.loadFactor * 100),
              ageFactorNote: info.ageFactorNote,
              detectedGoal: info.goalInfo.label,
              goalDistanceKm: info.goalInfo.targetDistanceKm,
              goalPaceFormatted: info.goalInfo.targetPaceSec ? formatPaceMinKm(info.goalInfo.targetPaceSec) : null,
              trainingBasePaceFormatted: formatPaceMinKm(info.basePaceSec),
              goalGapSeconds: info.goalGapSeconds,
              goalCoachNote: info.goalCoachNote,
            };
            if (typeof req.body?.installation_id === 'string') {
              void sendPushToInstallation(req.body.installation_id, {
                title: 'Treinador IA · Planilha pronta!',
                body:
                  typeof planData.title === 'string' && planData.title.trim()
                    ? planData.title.trim()
                    : 'Sua nova planilha de treinos foi gerada com sucesso.',
                tag: 'corridas-plan-generated',
                url: '/',
                renotify: true,
              });
            }
            return res.json({ ...planData, analysis });
          }
        } catch (aiErr) {
          console.warn('AI call failed, falling back to algorithmic plan:', aiErr);
        }
      }

      const fallbackPlan = generateLocalPlan(req.body, sortedRuns);
      if (typeof req.body?.installation_id === 'string') {
        void sendPushToInstallation(req.body.installation_id, {
          title: 'Treinador IA · Planilha pronta!',
          body: fallbackPlan.title || 'Sua nova planilha de treinos foi gerada.',
          tag: 'corridas-plan-generated',
          url: '/',
          renotify: true,
        });
      }
      res.json(fallbackPlan);
    } catch (error: any) {
      console.error('Error generating training plan:', error);
      const sortedRuns = sanitizeAndSortRuns(req.body?.runs);
      const fallbackPlan = generateLocalPlan(req.body || {}, sortedRuns);
      res.json(fallbackPlan);
    }
  });

  const TRAIL_PROMPT_INSTRUCTIONS = `
Você é um treinador especialista em Trail Running e Corrida de Montanha.
Ao gerar uma planilha de Trail Running:
1. Prescreva o volume considerando a altimetria acumulada (D+ em metros) e o tempo de esforço ("tempo de pé").
2. Inclua treinos específicos de Tiro em Ladeira/Rampa (Hill Repeats) para fortalecer quadríceps e potência metabólica.
3. Inclua fortalecimento específico para quadríceps (frenagem em descida), tornozelos e estabilização de core.
4. Prescreva longões com metas de D+ acumulado e orientação de hidratação/nutrição a cada 45 minutos.
5. Indique zonas de Frequência Cardíaca (Z2/Z3) em vez de focar estritamente em pace por minuto nas subidas.
6. Adapte as orientações técnicas ao tipo de terreno escolhido pelo atleta.
`.trim();

  const ALLOWED_TRAIL_LEVELS = new Set([
    'Iniciante Trilha',
    'Intermediário Montanha',
    'Avançado / Ultra',
  ]);
  const ALLOWED_TRAIL_TERRAINS = new Set([
    'Estradão de Terra',
    'Trilha Técnica (Pedras/Raízes)',
    'Single Track',
    'Misto',
  ]);
  const ALLOWED_TRAIL_WORKOUT_TYPES = new Set([
    'Ladeira',
    'Longão D+',
    'Ritmo Trilha',
    'Leve',
    'Fortalecimento',
    'Prova Trail',
  ]);

  function generateLocalTrailPlan(params: {
    trailLevel: string;
    terrainType: string;
    targetDistanceKm: number;
    targetDPlusMeters: number;
    availableDays: WeekdayKey[];
    availableDayLabels: string[];
    safeAge: number | null;
    safeWeight: number | null;
    estimatedMaxHr: number | null;
    maxHrObs: number;
    trailRunsCount: number;
    totalEle: number;
    maxSingleEle: number;
    notice: string;
  }) {
    const {
      trailLevel,
      terrainType,
      targetDistanceKm,
      targetDPlusMeters,
      availableDayLabels,
      safeAge,
      estimatedMaxHr,
      maxHrObs,
      trailRunsCount,
      totalEle,
      maxSingleEle,
      notice,
    } = params;

    const count = availableDayLabels.length;
    const isBeginner = trailLevel === 'Iniciante Trilha';
    const isAdvanced = trailLevel === 'Avançado / Ultra';

    const levelFactor = isBeginner ? 0.72 : isAdvanced ? 1.05 : 0.88;
    const longDist = round1(clamp(targetDistanceKm * (isBeginner ? 0.65 : isAdvanced ? 0.85 : 0.75), 4, 60));
    const longDPlus = Math.round(targetDPlusMeters * (isBeginner ? 0.5 : isAdvanced ? 0.7 : 0.6));

    const maxHr = estimatedMaxHr || 180;
    const z2Text = `Z2 (${Math.round(maxHr * 0.6)}–${Math.round(maxHr * 0.7)} bpm)`;
    const z3Text = `Z3 (${Math.round(maxHr * 0.7)}–${Math.round(maxHr * 0.8)} bpm)`;
    const z4Text = `Z4 (${Math.round(maxHr * 0.8)}–${Math.round(maxHr * 0.9)} bpm)`;

    const hrSourceNote =
      maxHrObs >= 120
        ? `FC máx. observada nos seus treinos: ${maxHrObs} bpm`
        : safeAge
          ? `FC máx. estimada (Tanaka): ${maxHr} bpm`
          : 'referência de esforço percebido (Z2/Z3)';

    const hillReps = isBeginner ? '6x 45s' : isAdvanced ? '10x 90s' : '8x 60s';
    const terrainTip =
      terrainType === 'Trilha Técnica (Pedras/Raízes)'
        ? 'Em pedras e raízes, mantenha olhos 2–3 metros à frente e passadas curtas para estabilidade.'
        : terrainType === 'Single Track'
          ? 'No single track, priorize agilidade lateral e cadência constante ao contornar curvas.'
          : terrainType === 'Misto'
            ? 'Alterne a pisada entre trechos firmes e irregulares e redobre a atenção em áreas com lama.'
            : 'No estradão de terra, trabalhe ritmo constante e postura ereta nas subidas.';

    const stamp = Date.now();
    const workouts: {
      id: string;
      day: string;
      type: 'Ladeira' | 'Longão D+' | 'Ritmo Trilha' | 'Leve' | 'Fortalecimento' | 'Prova Trail';
      distanceKm: number;
      targetDPlus: number;
      targetPaceOrHr: string;
      description: string;
    }[] = [];

    for (let i = 0; i < count; i++) {
      const day = availableDayLabels[i];

      if (count === 1) {
        workouts.push({
          id: `trail-local-${stamp}-${i}`,
          day,
          type: 'Longão D+',
          distanceKm: longDist,
          targetDPlus: longDPlus,
          targetPaceOrHr: `FC ${z2Text}`,
          description: `Sessão única semanal simulando ${terrainType}: caminhe forte nas subidas íngremes, mantenha trote fluido no plano e hidrate-se/alimente-se a cada 45 min. ${terrainTip}`,
        });
      } else if (i === count - 1) {
        workouts.push({
          id: `trail-local-${stamp}-${i}`,
          day,
          type: 'Longão D+',
          distanceKm: longDist,
          targetDPlus: longDPlus,
          targetPaceOrHr: `FC ${z2Text}`,
          description: `Longão de montanha com meta de +${longDPlus}m D+ em ${terrainType}. Use mochila ou cinto de hidratação e faça reposição de líquidos/carboidratos a cada 45 min. ${terrainTip}`,
        });
      } else if (i === 0) {
        const dist = round1(clamp(targetDistanceKm * 0.35 * levelFactor, 3, 18));
        const dplus = Math.round(targetDPlusMeters * 0.25);
        workouts.push({
          id: `trail-local-${stamp}-${i}`,
          day,
          type: 'Ladeira',
          distanceKm: dist,
          targetDPlus: dplus,
          targetPaceOrHr: `FC ${z3Text} / ${z4Text}`,
          description: `Aquecimento 10–15 min leve + ${hillReps} de tiro em ladeira/rampa forte com descida caminhando para recuperar + 10 min de soltura. Foco em força de quadríceps e potência de impulsão.`,
        });
      } else if (i === 1 && count >= 4) {
        workouts.push({
          id: `trail-local-${stamp}-${i}`,
          day,
          type: 'Fortalecimento',
          distanceKm: 0,
          targetDPlus: 0,
          targetPaceOrHr: 'Treino Funcional (35–45 min)',
          description: 'Fortalecimento específico para descidas e estabilidade: agachamento unipodal (3x10 cada perna), avanço/afundo excêntrico lento, elevação de panturrilha, propriocepção de tornozelo e prancha de core.',
        });
      } else if (i === count - 2 && count >= 3) {
        const dist = round1(clamp(targetDistanceKm * 0.45 * levelFactor, 4, 24));
        const dplus = Math.round(targetDPlusMeters * 0.32);
        workouts.push({
          id: `trail-local-${stamp}-${i}`,
          day,
          type: 'Ritmo Trilha',
          distanceKm: dist,
          targetDPlus: dplus,
          targetPaceOrHr: `FC ${z2Text} / ${z3Text}`,
          description: `Rodagem progressiva em ${terrainType}: controle as subidas pela FC (sem olhar pace por km) e solte as pernas com passadas curtas e rápidas nas descidas. ${terrainTip}`,
        });
      } else {
        const dist = round1(clamp(targetDistanceKm * 0.3 * levelFactor, 3, 14));
        const dplus = Math.round(targetDPlusMeters * 0.12);
        workouts.push({
          id: `trail-local-${stamp}-${i}`,
          day,
          type: 'Leve',
          distanceKm: dist,
          targetDPlus: dplus,
          targetPaceOrHr: `FC ${z2Text}`,
          description: `Corrida aeróbica leve e regenerativa em terreno confortável para soltar a musculatura e acumular tempo de pé sem sobrecarga articular.`,
        });
      }
    }

    const totalPlannedDPlus = workouts.reduce((sum, w) => sum + w.targetDPlus, 0);
    const historyNote =
      trailRunsCount > 0
        ? `Considerando suas ${trailRunsCount} corridas com altimetria (${totalEle.toLocaleString('pt-BR')} m D+ acumulados; maior subida: ${maxSingleEle} m D+).`
        : 'Base inicial de adaptação em trilha (sem histórico prévio com D+ >= 40 m).';

    return {
      title: `Planilha Trail (${trailLevel}): ${Math.round(targetDistanceKm * 10) / 10} km (+${Math.round(targetDPlusMeters)}m D+)`,
      summary: `Plano semanal distribuído exclusivamente nos dias selecionados (${availableDayLabels.join(', ')}), focado em ${terrainType.toLowerCase()}, tiros de ladeira, fortalecimento para descidas e controle cardíaco (${hrSourceNote}). ${historyNote}`,
      totalPlannedDPlus,
      workouts,
      generatedAt: new Date().toISOString(),
      source: 'algorithm' as const,
      notice,
    };
  }

  app.post('/api/generate-trail-plan', async (req, res) => {
    if (!isSameOriginMutation(req)) {
      return res.status(403).json({ error: 'Origem não autorizada.' });
    }
    try {
      const raw = req.body || {};
      const trailLevel =
        typeof raw.trailLevel === 'string' && ALLOWED_TRAIL_LEVELS.has(raw.trailLevel)
          ? raw.trailLevel
          : 'Iniciante Trilha';
      const terrainType =
        typeof raw.terrainType === 'string' && ALLOWED_TRAIL_TERRAINS.has(raw.terrainType)
          ? raw.terrainType
          : 'Estradão de Terra';

      const targetDistanceKm = Number(raw.targetDistanceKm);
      const targetDPlusMeters = Number(raw.targetDPlusMeters);
      const availableDays = sanitizeAvailableDays(raw.availableDays, raw.daysPerWeek);
      const daysPerWeekNum = availableDays.length;
      const ageNum = raw.age !== undefined && raw.age !== '' ? Number(raw.age) : null;
      const weightNum = raw.weight !== undefined && raw.weight !== '' ? Number(raw.weight) : null;

      if (!Number.isFinite(targetDistanceKm) || targetDistanceKm < 1 || targetDistanceKm > 250) {
        return res.status(400).json({ error: 'Distância alvo deve estar entre 1 e 250 km.' });
      }
      if (!Number.isFinite(targetDPlusMeters) || targetDPlusMeters < 0 || targetDPlusMeters > 15000) {
        return res.status(400).json({ error: 'Altimetria alvo (D+) deve estar entre 0 e 15.000 m.' });
      }
      if (daysPerWeekNum < 1 || daysPerWeekNum > 7) {
        return res.status(400).json({ error: 'Selecione entre 1 e 7 dias disponíveis na semana.' });
      }

      const safeAge = ageNum !== null && Number.isFinite(ageNum) && ageNum >= 12 && ageNum <= 100 ? Math.round(ageNum) : null;
      const safeWeight = weightNum !== null && Number.isFinite(weightNum) && weightNum >= 30 && weightNum <= 250 ? Math.round(weightNum * 10) / 10 : null;

      const sortedRuns = sanitizeAndSortRuns(raw.runs);
      const trailHistory = sortedRuns.filter(r => (r.elevationGain || 0) >= 40);
      const totalEle = Math.round(sortedRuns.reduce((sum, r) => sum + (r.elevationGain || 0), 0));
      const maxSingleEle = Math.round(sortedRuns.reduce((max, r) => Math.max(max, r.elevationGain || 0), 0));
      const totalKm = Math.round(sortedRuns.reduce((sum, r) => sum + r.distance, 0) * 10) / 10;
      const hrRuns = sortedRuns.filter(r => typeof r.avgHr === 'number' && r.avgHr > 0);
      const maxHrObs = sortedRuns.reduce((max, r) => Math.max(max, r.maxHr || 0), 0);
      const avgHrObs = hrRuns.length > 0 ? Math.round(hrRuns.reduce((s, r) => s + (r.avgHr || 0), 0) / hrRuns.length) : null;
      const estimatedMaxHr = maxHrObs >= 120 ? maxHrObs : safeAge ? Math.round(208 - 0.7 * safeAge) : null;

      const rawLang = typeof raw.language === 'string' ? raw.language.toLowerCase() : 'pt-br';
      const userLang: 'pt-BR' | 'en' | 'es' = rawLang.startsWith('en')
        ? 'en'
        : rawLang.startsWith('es')
          ? 'es'
          : 'pt-BR';
      const languageLabel =
        userLang === 'en' ? 'English' : userLang === 'es' ? 'Spanish' : 'Brazilian Portuguese (pt-BR)';
      const availableDayLabels = getWeekdayLabels(availableDays, userLang);
      const availableDaysText = availableDayLabels.join(', ');

      const apiKey = process.env.GEMINI_API_KEY;
      const hasValidKey = Boolean(apiKey && apiKey !== 'MY_GEMINI_API_KEY' && apiKey.trim().length > 10);

      if (!hasValidKey) {
        const localPlan = generateLocalTrailPlan({
          trailLevel,
          terrainType,
          targetDistanceKm,
          targetDPlusMeters,
          availableDays,
          availableDayLabels,
          safeAge,
          safeWeight,
          estimatedMaxHr,
          maxHrObs,
          trailRunsCount: trailHistory.length,
          totalEle,
          maxSingleEle,
          notice: 'Modo offline/algoritmo: configure GEMINI_API_KEY em Settings > Secrets (ou no Render) para gerar com Gemini IA.',
        });
        if (typeof raw.installation_id === 'string') {
          void sendPushToInstallation(raw.installation_id, {
            title: 'Treinador Trail · Planilha pronta!',
            body: localPlan.title,
            tag: 'corridas-trail-plan-generated',
            url: '/',
            renotify: true,
          });
        }
        return res.json(localPlan);
      }

      const recentTrailCalibration = buildRecentHistoryCalibration(sortedRuns);
      const historySummary =
        sortedRuns.length === 0
          ? 'Atleta sem corridas registradas anteriormente (início do histórico).'
          : `${recentTrailCalibration.promptBlock}\n\nResumo acumulado geral: ${sortedRuns.length} corridas (${totalKm} km totais), sendo ${trailHistory.length} com D+ >= 40m. ` +
            `Altimetria total acumulada: ${totalEle} m D+ | Maior subida única: ${maxSingleEle} m D+` +
            `${estimatedMaxHr ? ` | FC máx. ${maxHrObs >= 120 ? 'observada' : 'estimada (Tanaka)'}: ${estimatedMaxHr} bpm` : ''}` +
            `${avgHrObs ? ` | FC média observada: ${avgHrObs} bpm` : ''}.`;

      const systemInstruction = `${TRAIL_PROMPT_INSTRUCTIONS}
Escreva "title", "summary", cada "day" e cada "description" em ${languageLabel}.
Mantenha o campo "type" de cada treino estritamente como um destes valores exatos: "Ladeira", "Longão D+", "Ritmo Trilha", "Leve", "Fortalecimento", "Prova Trail".
Gere exatamente ${daysPerWeekNum} treinos para a semana, UM para cada dia da semana disponível informado pelo atleta: ${availableDaysText}.
NÃO agende treinos em nenhum outro dia da semana fora dessa lista.`;

      const promptInput = `Crie uma planilha semanal personalizada de Trail Running com base nos dados abaixo:
- Nível em montanha: ${trailLevel}
- Distância alvo: ${Math.round(targetDistanceKm * 10) / 10} km
- Altimetria alvo (D+): ${Math.round(targetDPlusMeters)} m
- Tipo de terreno: ${terrainType}
- Dias da semana disponíveis para treino (${daysPerWeekNum} dias): ${availableDaysText} (use EXCLUSIVAMENTE esses dias)
${safeAge ? `- Idade: ${safeAge} anos\n` : ''}${safeWeight ? `- Peso: ${safeWeight} kg\n` : ''}
${historySummary}`;

      try {
        const interaction = await getAiClient(apiKey!).interactions.create({
          model: 'gemini-helium',
          input: promptInput,
          system_instruction: systemInstruction,
          store: false,
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: {
              type: 'object',
              properties: {
                title: { type: 'string' },
                summary: { type: 'string' },
                totalPlannedDPlus: { type: 'number' },
                workouts: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      day: { type: 'string' },
                      type: {
                        type: 'string',
                        enum: [
                          'Ladeira',
                          'Longão D+',
                          'Ritmo Trilha',
                          'Leve',
                          'Fortalecimento',
                          'Prova Trail',
                        ],
                      },
                      distanceKm: { type: 'number' },
                      targetDPlus: { type: 'number' },
                      targetPaceOrHr: { type: 'string' },
                      description: { type: 'string' },
                    },
                    required: ['day', 'type', 'distanceKm', 'targetDPlus', 'targetPaceOrHr', 'description'],
                  },
                },
              },
              required: ['title', 'summary', 'totalPlannedDPlus', 'workouts'],
            },
          },
        });

        const rawText = interaction.output_text?.trim() || '';
        const cleaned = rawText
          .replace(/^```json\s*/i, '')
          .replace(/^```\s*/, '')
          .replace(/\s*```$/, '');
        const parsed = JSON.parse(cleaned || '{}');

        if (parsed && Array.isArray(parsed.workouts) && parsed.workouts.length > 0) {
          const normalizedWorkouts = parsed.workouts.slice(0, 14).map((w: any, idx: number) => ({
            id: `trail-${Date.now()}-${idx}`,
            day: typeof w?.day === 'string' && w.day.trim() ? w.day.trim() : availableDayLabels[idx] || `Dia ${idx + 1}`,
            type:
              typeof w?.type === 'string' && ALLOWED_TRAIL_WORKOUT_TYPES.has(w.type)
                ? w.type
                : 'Leve',
            distanceKm:
              Number.isFinite(Number(w?.distanceKm)) && Number(w.distanceKm) >= 0
                ? Math.round(Number(w.distanceKm) * 10) / 10
                : 0,
            targetDPlus:
              Number.isFinite(Number(w?.targetDPlus)) && Number(w.targetDPlus) >= 0
                ? Math.round(Number(w.targetDPlus))
                : 0,
            targetPaceOrHr:
              typeof w?.targetPaceOrHr === 'string' && w.targetPaceOrHr.trim()
                ? w.targetPaceOrHr.trim()
                : 'FC Z2',
            description:
              typeof w?.description === 'string' && w.description.trim()
                ? w.description.trim()
                : '',
          }));

          const computedDPlus = normalizedWorkouts.reduce(
            (sum: number, w: { targetDPlus: number }) => sum + w.targetDPlus,
            0
          );
          const rawTotalDPlus = Number(parsed.totalPlannedDPlus);
          const totalPlannedDPlus =
            Number.isFinite(rawTotalDPlus) && rawTotalDPlus > 0
              ? Math.round(rawTotalDPlus)
              : computedDPlus;

          const plan = {
            title:
              typeof parsed.title === 'string' && parsed.title.trim()
                ? parsed.title.trim()
                : `Planilha Trail: ${targetDistanceKm} km (+${Math.round(targetDPlusMeters)}m D+)`,
            summary:
              typeof parsed.summary === 'string' && parsed.summary.trim()
                ? parsed.summary.trim()
                : '',
            totalPlannedDPlus,
            workouts: normalizedWorkouts,
            generatedAt: new Date().toISOString(),
            source: 'gemini' as const,
          };

          if (typeof raw.installation_id === 'string') {
            void sendPushToInstallation(raw.installation_id, {
              title: 'Treinador IA Trail · Planilha pronta!',
              body: plan.title,
              tag: 'corridas-trail-plan-generated',
              url: '/',
              renotify: true,
            });
          }

          return res.json(plan);
        }
      } catch (aiErr: any) {
        console.warn('Trail AI call failed, returning labeled local plan:', aiErr?.message || aiErr);
      }

      const fallbackPlan = generateLocalTrailPlan({
        trailLevel,
        terrainType,
        targetDistanceKm,
        targetDPlusMeters,
        availableDays,
        availableDayLabels,
        safeAge,
        safeWeight,
        estimatedMaxHr,
        maxHrObs,
        trailRunsCount: trailHistory.length,
        totalEle,
        maxSingleEle,
        notice: 'Serviço Gemini IA indisponível no momento — planilha gerada no modo offline/algoritmo local.',
      });
      return res.json(fallbackPlan);
    } catch (error: any) {
      console.error('Error generating trail plan:', error?.message || error);
      return res.status(500).json({
        error: 'Erro ao gerar planilha de Trail Running. Tente novamente em instantes.',
      });
    }
  });

  const server = http.createServer(app);

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR !== 'true',
        ws: { server },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(
      express.static(path.join(__dirname, 'dist'), {
        dotfiles: "allow",
        setHeaders: (res, filePath) => {
          if (
            filePath.endsWith('sw.js') ||
            filePath.endsWith('manifest.webmanifest') ||
            filePath.endsWith('index.html')
          ) {
            res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
          } else if (filePath.includes(`${path.sep}icons${path.sep}`)) {
            res.setHeader('Cache-Control', 'public, max-age=3600, must-revalidate');
          }
        },
      })
    );
    app.get('*', (req, res) => {
      if (req.path.startsWith('/api/')) {
        return res.status(404).json({ error: 'Rota não encontrada.' });
      }
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.sendFile(path.join(__dirname, 'dist', 'index.html'));
    });
  }

  const defaultPort = process.env.NODE_ENV === 'production' ? 8080 : 3000;
  const PORT = Number(process.env.PORT || defaultPort);
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://0.0.0.0:${PORT} (${process.env.NODE_ENV || 'development'})`);
  });
  // Align timeouts above Cloud Run / reverse-proxy keep-alive (~65s) to prevent intermittent 502s
  server.keepAliveTimeout = 120_000;
  server.headersTimeout = 125_000;

  let shuttingDown = false;
  const gracefulShutdown = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`Received ${signal}, shutting down gracefully...`);
    const forceTimer = setTimeout(() => {
      console.error('Forced shutdown after timeout.');
      process.exit(1);
    }, 9_500);
    forceTimer.unref();

    server.close(async () => {
      try {
        await closePool();
      } catch (err) {
        console.error('Error closing PostgreSQL pool:', err);
      }
      clearTimeout(forceTimer);
      process.exit(0);
    });
  };

  process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
  process.on('SIGINT', () => gracefulShutdown('SIGINT'));
}

process.on('unhandledRejection', (reason) => {
  console.error('Unhandled promise rejection:', reason);
});

startServer();
