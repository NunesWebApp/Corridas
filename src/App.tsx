/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Plus,
  Calendar,
  Clock,
  MapPin,
  TrendingUp,
  Award,
  Trash2,
  Edit3,
  Target,
  Flame,
  Trophy,
  BarChart3,
  X,
  Check,
  Footprints,
  AlertCircle,
  Settings,
  Sparkles,
  User,
  Activity,
  CheckCircle2,
  Loader2,
  HelpCircle,
  BookOpen,
  Download,
  Upload,
  HardDrive,
  FileUp,
  Sun,
  Moon,
  CloudRain,
  Wind,
  Thermometer,
  Mountain,
  Heart,
  Share2,
  Search,
  SlidersHorizontal,
  ListOrdered,
  Camera,
  ImagePlus,
  AlertTriangle,
  SkipForward,
  RotateCcw,
  Link2,
  CheckSquare,
  Square,
  ListChecks,
  ExternalLink,
  Bell,
  Newspaper,
  Navigation,
  Zap,
  Archive
} from 'lucide-react';
import { parseStravaCsv, parseStravaGpx, parseGarminFit, parseGarminTcx } from './utils/stravaImport';
import {
  evaluatePlanSync,
  getWorkoutStableId,
  type SyncedWorkoutItem,
} from './utils/planSync';
import { initAnalytics, trackPageView, trackEvent } from './utils/analytics';
import {
  deleteSyncedRun,
  flushPendingDeletes,
  flushPendingTelemetryPings,
  getOrCreateInstallationId,
  processSyncOutbox,
  sendOrQueueTelemetryPing,
  syncRunsBatch,
} from './utils/offlineSync';
import {
  computeSegmentedMonthlyStats,
  idbGetAllCachedRuns,
  idbGetMonthlyStatsSummary,
  idbReplaceCachedRuns,
  idbSaveMonthlyStatsSummary,
  isIndexedDbAvailable,
  isRunTrailModality,
  migrateLegacyLocalStorageToIndexedDb,
  type MonthlyStatsSummarySnapshot,
} from './lib/indexedDb';
import { useThemePreference } from './lib/theme';
import { SponsorBanner } from './components/SponsorBanner';
import {
  RunPhoto,
  getAllPhotos,
  savePhotos,
  deletePhotosByIds,
  deletePhotosByRunId,
  replaceAllPhotos,
  mergePhotos,
  groupPhotosByRun,
  compressImageToDataUrl,
  getProfileAvatar,
  saveProfileAvatar,
  deleteProfileAvatar,
  isSafeAvatarUrl,
} from './utils/photoStore';
import { onAuthStateChanged } from 'firebase/auth';
import { auth, hasFirebasePasswordProvider } from './lib/firebase';
import {
  checkRemoteProfileSession,
  fetchRemoteAthleteProfile,
  getAthleteInitials,
  isAthleteProfileComplete,
  loadAthleteMeta,
  saveAthleteMeta,
  syncPendingAthleteProfile,
  type AthleteMeta,
} from './utils/athleteProfile';
import AthleteProfileModal from './components/AthleteProfileModal';
import ProfileCompletionNotice from './components/ProfileCompletionNotice';
import GoalCelebration, { CelebrationPayload } from './components/GoalCelebration';
import SocialShareModal from './components/SocialShareModal';
import RacePredictorModal from './components/RacePredictorModal';
import ShoeTrackerModal, { Shoe } from './components/ShoeTrackerModal';
import BadgesModal, { BADGE_DEFINITIONS } from './components/BadgesModal';
import RunSplitsModal from './components/RunSplitsModal';
import RunCalendarFilter from './components/RunCalendarFilter';
import PhotoLightboxModal from './components/PhotoLightboxModal';
import StravaConnectCard, { type SyncedStravaRun } from './components/StravaConnectCard';
import CloudAccountCard, { type CloudSyncedRun } from './components/CloudAccountCard';
import MotivationToast, { type ToastPayload } from './components/MotivationToast';
import NotificationsModal from './components/NotificationsModal';
import PrivacyPolicyModal from './components/PrivacyPolicyModal';
import FeedTab from './components/FeedTab';
import { fetchMyFriends } from './utils/social';
import TrailModePanel from './components/TrailModePanel';
import WeekdaySelector, {
  normalizeAvailableDays,
  type WeekdayKey,
} from './components/WeekdaySelector';
import LiveTrackerModal from './components/LiveTrackerModal';
import ArchivedPlansSection from './components/ArchivedPlansSection';
import SplashScreen from './components/SplashScreen';
import NewYearCelebration from './components/NewYearCelebration';
import ForcePasswordResetModal from './components/ForcePasswordResetModal';
import WorkoutFocusPlanModal, { type WorkoutFocusPlan } from './components/WorkoutFocusPlanModal';
import { initAudioUnlock, playSound } from './utils/audio';
import type { PaceZone } from './utils/runZones';
import {
  createArchivedPlanEntry,
  loadArchivedPlans,
  saveArchivedPlans,
  sanitizeArchivedPlans,
  MAX_ARCHIVED_PLANS,
  type ArchivedTrainingPlan,
} from './utils/planArchive';
import {
  checkAndFireOfflineNotifications,
  getNotificationPermission,
  loadNotificationPrefs,
  type NotificationPrefs,
} from './utils/notifications';
import { getRandomWorkoutMessage } from './utils/workoutMessages';
import {
  LANGUAGE_OPTIONS,
  normalizeAppLanguage,
  type SupportedLanguage,
} from './i18n';

// Redirecionamento imediato no navegador para qualquer acesso vindo de ai.studio
if (typeof window !== 'undefined') {
  const currentHost = window.location.hostname.toLowerCase();
  if (currentHost === 'ai.studio' || currentHost.endsWith('.ai.studio')) {
    const safePath =
      '/' +
      `${window.location.pathname || '/'}${window.location.search || ''}${window.location.hash || ''}`.replace(
        /^[\\/]+/,
        ''
      );
    try {
      const target = new URL(safePath, 'https://corridas-de-rua.app');
      if (target.origin === 'https://corridas-de-rua.app') {
        window.location.replace(target.toString());
      }
    } catch {
      window.location.replace('https://corridas-de-rua.app/');
    }
  }
}

function isSafeStravaUrl(url?: string): boolean {
  return typeof url === 'string' && /^https:\/\/www\.strava\.com\/activities\/\d+$/.test(url);
}

function RoadIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M4 20 9 4" />
      <path d="M20 20 15 4" />
      <path d="M12 4v2" />
      <path d="M12 10v3" />
      <path d="M12 17v3" />
    </svg>
  );
}

export type WeatherCondition = 'Sol' | 'Chuva' | 'Vento';

export interface HeartRateZone {
  zone: string;
  label: string;
  minBpm: number;
  maxBpm: number;
}

export interface LapItem {
  distanceKm: number;
  timeSeconds: number;
  paceSeconds: number;
}

export interface WarmupCooldownItem {
  distanceKm: number;
  timeSeconds: number;
}

export interface Run {
  id: string;
  date: string; // YYYY-MM-DD
  distance: number; // in km
  timeSeconds: number; // total time in seconds
  paceSeconds: number; // seconds per km
  type: 'Treino' | 'Leve' | 'Longão' | 'Intervalado' | 'Ritmo' | 'Prova' | 'Trail';
  modality?: 'run' | 'trail';
  notes?: string;
  elevationGain?: number; // meters climbed (D+)
  tss?: number;
  acwrRatio?: number;
  strideLengthCm?: number;
  groundContactTimeMs?: number;
  verticalOscillationCm?: number;
  temperature?: number; // Celsius
  weather?: WeatherCondition;
  avgHr?: number; // bpm
  maxHr?: number; // bpm
  avgCadence?: number; // spm
  maxCadence?: number; // spm
  avgWatts?: number; // W
  gapPaceSeconds?: number; // s/km
  laps?: LapItem[];
  warmup?: WarmupCooldownItem;
  cooldown?: WarmupCooldownItem;
  shoeId?: string;
  startTime?: string; // HH:MM
  planWorkoutId?: string;
  stravaActivityId?: string;
  stravaUrl?: string;
  summaryPolyline?: string;
  source?: 'manual' | 'strava_file' | 'strava_api' | 'gps_live' | 'fit' | 'gpx' | 'tcx' | 'csv';
  synced?: boolean;
}

export interface UserProfile {
  age: string;
  height: string;
  weight: string;
  level: string;
  goal: string;
  duration: 'weekly' | 'monthly';
  daysPerWeek: string;
  availableDays?: WeekdayKey[];
}

export interface GeneratedWorkout {
  id?: string;
  day: string;
  type: 'Treino' | 'Leve' | 'Longão' | 'Intervalado' | 'Ritmo' | 'Prova';
  distance: number;
  targetPace: string;
  description: string;
  completed?: boolean; // true = manual done, false = manually reopened, undefined = auto-sync
  skipped?: boolean; // true = user skipped (optional, stops alerts)
  linkedRunId?: string;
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
  hrSource?: 'observed' | 'tanaka';
  hrRunsCount?: number;
  avgHrObserved?: number | null;
  maxHrObserved?: number | null;
  hrZones?: HeartRateZone[];
  paceZones?: PaceZone[];
  loadFactorPercent: number;
  ageFactorNote: string;
  detectedGoal: string | null;
  goalDistanceKm?: number | null;
  goalPaceFormatted?: string | null;
  trainingBasePaceFormatted?: string;
  goalGapSeconds?: number | null;
  goalCoachNote?: string | null;
}

export interface TrainingPlan {
  title: string;
  summary: string;
  workouts: GeneratedWorkout[];
  analysis?: PlanAnalysis;
  createdAt?: string; // YYYY-MM-DD
}

const WORKOUT_TYPES: ('Treino' | 'Leve' | 'Longão' | 'Intervalado' | 'Ritmo' | 'Prova' | 'Trail')[] = [
  'Treino',
  'Leve',
  'Longão',
  'Intervalado',
  'Ritmo',
  'Prova',
  'Trail'
];

const TYPE_COLORS: Record<string, { bg: string; text: string; border: string }> = {
  'Treino': { bg: 'bg-blue-50', text: 'text-blue-700', border: 'border-blue-200' },
  'Leve': { bg: 'bg-emerald-50', text: 'text-emerald-700', border: 'border-emerald-200' },
  'Longão': { bg: 'bg-amber-50', text: 'text-amber-700', border: 'border-amber-200' },
  'Intervalado': { bg: 'bg-rose-50', text: 'text-rose-700', border: 'border-rose-200' },
  'Ritmo': { bg: 'bg-purple-50', text: 'text-purple-700', border: 'border-purple-200' },
  'Prova': { bg: 'bg-amber-100', text: 'text-amber-900', border: 'border-amber-300' },
  'Trail': { bg: 'bg-emerald-100', text: 'text-emerald-900', border: 'border-emerald-300' },
};

function formatDistance(km: number): string {
  return km.toFixed(2).replace('.', ',') + ' km';
}

function formatPaceInput(secondsPerKm: number): string {
  if (!secondsPerKm || isNaN(secondsPerKm) || secondsPerKm <= 0) return '';
  const rounded = Math.round(secondsPerKm);
  const mins = Math.floor(rounded / 60);
  const secs = rounded % 60;
  return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
}

function formatPace(secondsPerKm: number): string {
  if (!secondsPerKm || isNaN(secondsPerKm) || secondsPerKm <= 0) return '-';
  const rounded = Math.round(secondsPerKm);
  const mins = Math.floor(rounded / 60);
  const secs = rounded % 60;
  return `${mins}:${secs < 10 ? '0' : ''}${secs} min/km`;
}

function formatTime(totalSeconds: number): string {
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

function parseTimeToSeconds(timeStr: string): number {
  if (!timeStr) return 0;
  const trimmed = timeStr.trim();
  if (!/^(\d{1,2}:)?\d{1,3}:\d{2}$/.test(trimmed)) {
    return 0;
  }
  const parts = trimmed.split(':').map(Number);
  if (parts.some(isNaN)) return 0;
  if (parts.length === 3) {
    const [h, m, s] = parts;
    if (m >= 60 || s >= 60) return 0;
    return h * 3600 + m * 60 + s;
  } else if (parts.length === 2) {
    const [m, s] = parts;
    if (s >= 60) return 0;
    return m * 60 + s;
  }
  return 0;
}

function parsePaceToSeconds(paceStr: string): number {
  if (!paceStr) return 0;
  // Normalize 5'06", 5'06, "5:06 min/km" -> "5:06"
  const normalized = paceStr
    .trim()
    .toLowerCase()
    .replace(/min\/km|min|\/km/g, '')
    .replace(/[′'’]/g, ':')
    .replace(/[″"”]/g, '')
    .replace(',', '.')
    .trim();

  const clean = normalized.replace(/[^\d:.]/g, '');
  if (!clean) return 0;

  if (clean.includes(':')) {
    const parts = clean.split(':');
    if (parts.length !== 2) return 0;
    const m = parseInt(parts[0], 10);
    const s = parseInt(parts[1], 10);
    if (isNaN(m) || isNaN(s) || m < 0 || s < 0 || s >= 60) return 0;
    const total = m * 60 + s;
    return total > 0 && total <= 1800 ? total : 0;
  }

  if (clean.includes('.')) {
    const num = parseFloat(clean);
    if (isNaN(num) || num <= 0 || num > 30) return 0;
    return Math.round(num * 60);
  }

  const mins = parseInt(clean, 10);
  if (isNaN(mins) || mins <= 0 || mins > 30) return 0;
  return mins * 60;
}

function maskClockTimeInput(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 4);
  if (digits.length <= 2) return digits;
  return `${digits.slice(0, 2)}:${digits.slice(2)}`;
}

function maskDurationInput(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 6);
  if (digits.length <= 2) return digits;
  if (digits.length <= 4) {
    return `${digits.slice(0, digits.length - 2)}:${digits.slice(-2)}`;
  }
  return `${digits.slice(0, digits.length - 4)}:${digits.slice(-4, -2)}:${digits.slice(-2)}`;
}

function maskPaceInput(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 4);
  if (digits.length <= 2) return digits;
  return `${digits.slice(0, digits.length - 2)}:${digits.slice(-2)}`;
}

function getLocalTodayStr(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getMonday(d: Date): Date {
  const date = new Date(d);
  const day = date.getDay();
  const diff = date.getDate() - day + (day === 0 ? -6 : 1);
  return new Date(date.setDate(diff));
}

function getBmiCategory(bmi: number): string {
  if (bmi < 18.5) return 'Abaixo do peso';
  if (bmi < 25) return 'Peso adequado';
  if (bmi < 30) return 'Sobrepeso';
  return 'Obesidade';
}

function parseGoalPreview(goalText: string): { label: string | null; hasPace: boolean } {
  if (!goalText || typeof goalText !== 'string') return { label: null, hasPace: false };
  const text = goalText.toLowerCase().replace(',', '.').trim();
  let dist: number | null = null;
  let timeSec: number | null = null;
  let paceSec: number | null = null;

  if (/maratona/.test(text) && !/meia/.test(text)) {
    dist = 42.2;
  } else if (/meia\s*maratona|21(?:\.1)?\s*k\b/.test(text)) {
    dist = 21.1;
  } else {
    const dm = text.match(/(\d+(?:\.\d+)?)\s*(?:km|quilometros|quilômetros|k)\b/);
    if (dm) {
      const val = parseFloat(dm[1]);
      if (val >= 1 && val <= 100) dist = val;
    }
  }

  const pmMatch = text.match(/(?:pace|ritmo)(?:\s+de|\s+alvo|\s+m[eé]dio)?\s*(\d{1,2})\s*[:′'’]\s*(\d{2})/);
  if (pmMatch) {
    const m = parseInt(pmMatch[1], 10);
    const s = parseInt(pmMatch[2], 10);
    if (s < 60 && m * 60 + s >= 165 && m * 60 + s <= 900) {
      paceSec = m * 60 + s;
      if (dist) timeSec = Math.round(paceSec * dist);
    }
  }

  if (!paceSec && dist) {
    const hm = text.match(/(\d{1,2})\s*h(?:oras?)?\s*(\d{1,2})?\s*(?:min|m|minutos?)?\b/);
    const hms = text.match(/(\d{1,2}):(\d{2})(?::(\d{2}))?/);
    const mm = text.match(/(\d{1,3})\s*(?:min|minutos?|m\b|′|'|’)/);
    const bare = text.match(/(?:em|para|sub|abaixo\s+de|menos\s+de)\s*(\d{2,3})(?!\s*(?:sem|mes|m[eê]s|dia|ano|km|k\b|kg|cm|%))/);

    if (hms) {
      const a = parseInt(hms[1], 10);
      const b = parseInt(hms[2], 10);
      const c = hms[3] ? parseInt(hms[3], 10) : null;
      if (b < 60 && (c === null || c < 60)) timeSec = c !== null ? a * 3600 + b * 60 + c : a * 60 + b;
    } else if (hm) {
      const h = parseInt(hm[1], 10);
      const m = hm[2] ? parseInt(hm[2], 10) : 0;
      if (h >= 0 && h <= 12 && m < 60) timeSec = h * 3600 + m * 60;
    } else if (mm) {
      const mins = parseInt(mm[1], 10);
      if (mins > 0 && mins <= 600) timeSec = mins * 60;
    } else if (bare) {
      const mins = parseInt(bare[1], 10);
      if (mins >= 10 && mins <= 600) timeSec = mins * 60;
    }

    if (timeSec && timeSec > 0) {
      const computed = timeSec / dist;
      if (computed >= 165 && computed <= 900) {
        paceSec = computed;
      } else {
        timeSec = null;
      }
    }
  }

  if (dist && paceSec && timeSec) {
    return { label: `${String(dist).replace('.', ',')} km em ${formatTime(timeSec)} (${formatPace(paceSec)})`, hasPace: true };
  }
  if (dist && paceSec) {
    return { label: `${String(dist).replace('.', ',')} km @ ${formatPace(paceSec)}`, hasPace: true };
  }
  if (paceSec) {
    return { label: `Pace alvo ${formatPace(paceSec)}`, hasPace: true };
  }
  if (dist) {
    return { label: `Foco em ${String(dist).replace('.', ',')} km (sem tempo alvo)`, hasPace: false };
  }
  return { label: null, hasPace: false };
}

function LanguageFlag({ code, className = 'w-5 h-3.5' }: { code: SupportedLanguage; className?: string }) {
  const base = `${className} rounded-[3px] ring-1 ring-black/10 shadow-2xs shrink-0 block`;
  if (code === 'pt-BR') {
    return (
      <svg viewBox="0 0 28 20" className={base} aria-hidden="true">
        <rect width="28" height="20" fill="#009B3A" />
        <polygon points="14,2.2 25.2,10 14,17.8 2.8,10" fill="#FEDF00" />
        <circle cx="14" cy="10" r="4.6" fill="#002776" />
        <path d="M9.6 9.6c2.6-1.4 6.2-1.4 8.8.4" fill="none" stroke="#FFFFFF" strokeWidth="1" strokeLinecap="round" />
      </svg>
    );
  }
  if (code === 'en') {
    return (
      <svg viewBox="0 0 28 20" className={base} aria-hidden="true">
        <rect width="28" height="20" fill="#FFFFFF" />
        <rect y="0" width="28" height="2.2" fill="#B22234" />
        <rect y="4.4" width="28" height="2.2" fill="#B22234" />
        <rect y="8.8" width="28" height="2.2" fill="#B22234" />
        <rect y="13.2" width="28" height="2.2" fill="#B22234" />
        <rect y="17.6" width="28" height="2.4" fill="#B22234" />
        <rect width="12.5" height="11" fill="#3C3B6E" />
        <circle cx="3" cy="2.8" r="0.8" fill="#FFFFFF" />
        <circle cx="6.2" cy="2.8" r="0.8" fill="#FFFFFF" />
        <circle cx="9.4" cy="2.8" r="0.8" fill="#FFFFFF" />
        <circle cx="4.6" cy="5.5" r="0.8" fill="#FFFFFF" />
        <circle cx="7.8" cy="5.5" r="0.8" fill="#FFFFFF" />
        <circle cx="3" cy="8.2" r="0.8" fill="#FFFFFF" />
        <circle cx="6.2" cy="8.2" r="0.8" fill="#FFFFFF" />
        <circle cx="9.4" cy="8.2" r="0.8" fill="#FFFFFF" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 28 20" className={base} aria-hidden="true">
      <rect width="28" height="20" fill="#AA151B" />
      <rect y="5" width="28" height="10" fill="#F1BF00" />
      <rect x="6.5" y="7.5" width="3.2" height="5" rx="0.8" fill="#AA151B" />
      <rect x="7.2" y="8.5" width="1.8" height="2.2" rx="0.3" fill="#F1BF00" />
    </svg>
  );
}

export default function App() {
  const { t, i18n } = useTranslation();
  const currentLang: SupportedLanguage = normalizeAppLanguage(i18n.resolvedLanguage || i18n.language);
  const [isLangMenuOpen, setIsLangMenuOpen] = useState(false);
  const langMenuRef = useRef<HTMLDivElement | null>(null);
  const handleLanguageChange = (lng: SupportedLanguage) => {
    void i18n.changeLanguage(lng);
  };
  useEffect(() => {
    if (!isLangMenuOpen) return;
    const handleOutside = (event: MouseEvent | TouchEvent) => {
      if (langMenuRef.current && !langMenuRef.current.contains(event.target as Node)) {
        setIsLangMenuOpen(false);
      }
    };
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsLangMenuOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [isLangMenuOpen]);
  const txWorkoutType = (type: string) => t(`workoutTypes.${type}`, { defaultValue: type });
  const [activeTab, setActiveTab] = useState<'dashboard' | 'feed' | 'trail' | 'coach'>('dashboard');
  const [dashboardModality, setDashboardModality] = useState<'all' | 'run' | 'trail'>('all');
  const [cachedStatsSnapshot, setCachedStatsSnapshot] = useState<MonthlyStatsSummarySnapshot | null>(null);
  const { resolvedTheme, toggleQuickTheme } = useThemePreference();
  const hasHydratedIdbRunsRef = useRef(false);

  const [runs, setRuns] = useState<Run[]>(() => {
    try {
      const saved = localStorage.getItem('corridas_de_rua_runs_v1');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          return parsed.filter(
            (r: any) =>
              r &&
              typeof r.id === 'string' &&
              typeof r.date === 'string' &&
              /^\d{4}-\d{2}-\d{2}$/.test(r.date) &&
              typeof r.distance === 'number' &&
              r.distance > 0 &&
              typeof r.timeSeconds === 'number' &&
              r.timeSeconds > 0
          ).map((r: any) => ({
            ...r,
            paceSeconds: r.timeSeconds / r.distance,
            type: WORKOUT_TYPES.includes(r.type) ? r.type : 'Treino',
          }));
        }
      }
    } catch (e) {
      console.error(e);
    }
    return [];
  });
  const runsRef = useRef<Run[]>(runs);
  runsRef.current = runs;
  const [toast, setToast] = useState<ToastPayload | null>(null);

  const [monthlyGoal, setMonthlyGoal] = useState<number>(() => {
    try {
      const saved = localStorage.getItem('corridas_de_rua_goal_v1');
      if (saved) {
        const num = Number(saved);
        if (!isNaN(num) && num > 0) return num;
      }
    } catch (e) {
      console.error(e);
    }
    return 100;
  });

  const [weeklyGoal, setWeeklyGoal] = useState<number>(() => {
    try {
      const saved = localStorage.getItem('corridas_de_rua_weekly_goal_v1');
      if (saved) {
        const num = Number(saved);
        if (!isNaN(num) && num > 0) return num;
      }
    } catch (e) {
      console.error(e);
    }
    return 25;
  });

  const [userProfile, setUserProfile] = useState<UserProfile>(() => {
    try {
      const saved = localStorage.getItem('corridas_de_rua_profile_v1');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && typeof parsed === 'object') {
          const days = normalizeAvailableDays(parsed.availableDays, parsed.daysPerWeek);
          return {
            ...parsed,
            daysPerWeek: String(days.length),
            availableDays: days,
          };
        }
      }
    } catch (e) {
      console.error(e);
    }
    const defaultDays: WeekdayKey[] = ['tue', 'thu', 'sat', 'sun'];
    return {
      age: '30',
      height: '175',
      weight: '70',
      level: 'Intermediário',
      goal: 'Correr 10km em menos de 50 minutos',
      duration: 'weekly',
      daysPerWeek: String(defaultDays.length),
      availableDays: defaultDays,
    };
  });

  const [trainingPlan, setTrainingPlan] = useState<TrainingPlan | null>(() => {
    try {
      const saved = localStorage.getItem('corridas_de_rua_plan_v1');
      if (saved) return JSON.parse(saved);
    } catch (e) {
      console.error(e);
    }
    return null;
  });

  const [isGenerating, setIsGenerating] = useState(false);
  const [aiError, setAiError] = useState('');
  const [planRunSelectionMode, setPlanRunSelectionMode] = useState<'all' | 'selected'>('all');
  const [selectedPlanRunIds, setSelectedPlanRunIds] = useState<string[]>([]);
  const [historySelectionMode, setHistorySelectionMode] = useState(false);
  const coachFormRef = useRef<HTMLDivElement | null>(null);

  // Tutorial Modal
  const [isTutorialOpen, setIsTutorialOpen] = useState(false);

  useEffect(() => {
    if (isIndexedDbAvailable()) {
      if (!hasHydratedIdbRunsRef.current) return;
      void idbReplaceCachedRuns(runs).catch((e) => console.error(e));
      void idbSaveMonthlyStatsSummary(runs)
        .then((snap) => setCachedStatsSnapshot(snap))
        .catch((e) => console.error(e));
      return;
    }
    try {
      localStorage.setItem('corridas_de_rua_runs_v1', JSON.stringify(runs));
    } catch (e) {
      console.error(e);
    }
  }, [runs]);

  useEffect(() => {
    try {
      localStorage.setItem('corridas_de_rua_goal_v1', monthlyGoal.toString());
    } catch (e) {
      console.error(e);
    }
  }, [monthlyGoal]);

  useEffect(() => {
    try {
      localStorage.setItem('corridas_de_rua_weekly_goal_v1', weeklyGoal.toString());
    } catch (e) {
      console.error(e);
    }
  }, [weeklyGoal]);

  useEffect(() => {
    try {
      localStorage.setItem('corridas_de_rua_profile_v1', JSON.stringify(userProfile));
    } catch (e) {
      console.error(e);
    }
  }, [userProfile]);

  const [archivedPlans, setArchivedPlans] = useState<ArchivedTrainingPlan[]>(() => loadArchivedPlans());

  useEffect(() => {
    saveArchivedPlans(archivedPlans);
  }, [archivedPlans]);

  useEffect(() => {
    try {
      if (trainingPlan) {
        localStorage.setItem('corridas_de_rua_plan_v1', JSON.stringify(trainingPlan));
      } else {
        localStorage.removeItem('corridas_de_rua_plan_v1');
      }
    } catch (e) {
      console.error(e);
    }
  }, [trainingPlan]);

  const isSyncingRunsRef = useRef(false);
  const needsResyncRef = useRef(false);

  const syncPendingRuns = async () => {
    if (typeof window === 'undefined' || !window.navigator.onLine) return;
    if (isSyncingRunsRef.current) {
      needsResyncRef.current = true;
      return;
    }

    const pending = runsRef.current.filter(r => r.synced !== true);
    if (pending.length === 0) return;

    isSyncingRunsRef.current = true;
    try {
      const snapshotById = new Map<string, Run>(pending.map(r => [r.id, r]));
      const syncedIds = await syncRunsBatch(pending);
      if (syncedIds.length === 0) return;

      const syncedSet = new Set(syncedIds);
      setRuns(prev => {
        let changed = false;
        const next = prev.map(r => {
          if (!syncedSet.has(r.id) || r.synced === true) return r;
          const snap = snapshotById.get(r.id);
          if (
            snap &&
            snap.date === r.date &&
            snap.distance === r.distance &&
            snap.timeSeconds === r.timeSeconds &&
            snap.type === r.type &&
            (snap.notes || '') === (r.notes || '')
          ) {
            changed = true;
            return { ...r, synced: true };
          }
          return r;
        });
        if (changed) {
          runsRef.current = next;
          return next;
        }
        return prev;
      });
    } finally {
      isSyncingRunsRef.current = false;
      if (needsResyncRef.current) {
        needsResyncRef.current = false;
        void syncPendingRuns();
      }
    }
  };

  useEffect(() => {
    initAnalytics();
    getOrCreateInstallationId();
    void sendOrQueueTelemetryPing();

    let cancelled = false;
    void (async () => {
      try {
        await migrateLegacyLocalStorageToIndexedDb();
        const [snapshot, cachedRuns] = await Promise.all([
          idbGetMonthlyStatsSummary(),
          idbGetAllCachedRuns<Run>(),
        ]);
        if (cancelled) return;
        if (snapshot) {
          setCachedStatsSnapshot(snapshot);
        }
        const normalizedCached = cachedRuns
          .filter(
            (r) =>
              r &&
              typeof r.id === 'string' &&
              typeof r.date === 'string' &&
              /^\d{4}-\d{2}-\d{2}$/.test(r.date) &&
              typeof r.distance === 'number' &&
              r.distance > 0 &&
              typeof r.timeSeconds === 'number' &&
              r.timeSeconds > 0
          )
          .map((r) => ({
            ...r,
            paceSeconds: r.timeSeconds / r.distance,
            type: WORKOUT_TYPES.includes(r.type) ? r.type : ('Treino' as const),
          }));

        hasHydratedIdbRunsRef.current = true;
        if (normalizedCached.length > 0) {
          setRuns((prev) => {
            if (prev.length === 0) return normalizedCached;
            const merged = new Map<string, Run>();
            for (const item of normalizedCached) merged.set(item.id, item);
            for (const item of prev) merged.set(item.id, item);
            return Array.from(merged.values());
          });
        } else if (runsRef.current.length > 0) {
          void idbReplaceCachedRuns(runsRef.current);
          void idbSaveMonthlyStatsSummary(runsRef.current).then((snap) => {
            if (!cancelled) setCachedStatsSnapshot(snap);
          });
        }
      } catch (err) {
        hasHydratedIdbRunsRef.current = true;
        console.error(err);
      }
      if (!cancelled && typeof window !== 'undefined' && window.navigator.onLine) {
        void processSyncOutbox();
      }
    })();

    const handleOnline = () => {
      void processSyncOutbox();
      void flushPendingTelemetryPings();
      void flushPendingDeletes();
      void syncPendingRuns();
    };

    if (typeof window !== 'undefined') {
      if (window.navigator.onLine) {
        void flushPendingDeletes();
        void syncPendingRuns();
      }
      window.addEventListener('online', handleOnline);
      return () => {
        cancelled = true;
        window.removeEventListener('online', handleOnline);
      };
    }
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (activeTab === 'coach') {
      trackPageView('/treinador-ia', 'Treinador IA - Corridas de Rua');
    } else {
      trackPageView('/diario', 'Meu Diário - Corridas de Rua');
    }
  }, [activeTab]);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);

  const todayStr = getLocalTodayStr();
  const [formDate, setFormDate] = useState(todayStr);
  const [formDistance, setFormDistance] = useState('');
  const [formTime, setFormTime] = useState('');
  const [formPace, setFormPace] = useState('');
  const [formType, setFormType] = useState<'Treino' | 'Leve' | 'Longão' | 'Intervalado' | 'Ritmo' | 'Prova' | 'Trail'>('Treino');
  const [formElevation, setFormElevation] = useState('');
  const [formTemperature, setFormTemperature] = useState('');
  const [formWeather, setFormWeather] = useState<WeatherCondition | ''>('');
  const [formAvgHr, setFormAvgHr] = useState('');
  const [formMaxHr, setFormMaxHr] = useState('');
  const [formAvgCadence, setFormAvgCadence] = useState('');
  const [formMaxCadence, setFormMaxCadence] = useState('');
  const [formAvgWatts, setFormAvgWatts] = useState('');
  const lastEditedMetricRef = useRef<'time' | 'pace'>('time');
  const [formNotes, setFormNotes] = useState('');
  const [formError, setFormError] = useState('');

  const [isLapMode, setIsLapMode] = useState(false);
  const [formLaps, setFormLaps] = useState<Array<{ id: string; distanceInput: string; unit: 'm' | 'km'; timeInput: string }>>([
    { id: '1', distanceInput: '400', unit: 'm', timeInput: '' },
    { id: '2', distanceInput: '400', unit: 'm', timeInput: '' },
    { id: '3', distanceInput: '400', unit: 'm', timeInput: '' },
    { id: '4', distanceInput: '400', unit: 'm', timeInput: '' },
  ]);

  const [formWarmupDist, setFormWarmupDist] = useState('1000');
  const [formWarmupUnit, setFormWarmupUnit] = useState<'m' | 'km'>('m');
  const [formWarmupTime, setFormWarmupTime] = useState('');

  const [formCooldownDist, setFormCooldownDist] = useState('1000');
  const [formCooldownUnit, setFormCooldownUnit] = useState<'m' | 'km'>('m');
  const [formCooldownTime, setFormCooldownTime] = useState('');

  const lapSummary = useMemo(() => {
    let lapsKm = 0;
    let lapsSec = 0;
    const parsedLaps: Array<{ distanceKm: number; timeSeconds: number; paceSeconds: number }> = [];
    let fastestPace = Infinity;
    let slowestPace = 0;

    for (const l of formLaps) {
      const distVal = parseFloat(l.distanceInput.replace(',', '.')) || 0;
      const distKm = l.unit === 'm' ? distVal / 1000 : distVal;
      const timeSec = parseTimeToSeconds(l.timeInput);
      if (distKm > 0 && timeSec > 0) {
        const pace = timeSec / distKm;
        lapsKm += distKm;
        lapsSec += timeSec;
        parsedLaps.push({ distanceKm: distKm, timeSeconds: timeSec, paceSeconds: pace });
        if (pace < fastestPace) fastestPace = pace;
        if (pace > slowestPace) slowestPace = pace;
      }
    }

    const wDistVal = parseFloat(formWarmupDist.replace(',', '.')) || 0;
    const warmupKm = formWarmupUnit === 'm' ? wDistVal / 1000 : wDistVal;
    const warmupSec = parseTimeToSeconds(formWarmupTime);
    const hasWarmup = warmupKm > 0 && warmupSec > 0;
    const warmupObj = hasWarmup ? { distanceKm: warmupKm, timeSeconds: warmupSec } : undefined;

    const cDistVal = parseFloat(formCooldownDist.replace(',', '.')) || 0;
    const cooldownKm = formCooldownUnit === 'm' ? cDistVal / 1000 : cDistVal;
    const cooldownSec = parseTimeToSeconds(formCooldownTime);
    const hasCooldown = cooldownKm > 0 && cooldownSec > 0;
    const cooldownObj = hasCooldown ? { distanceKm: cooldownKm, timeSeconds: cooldownSec } : undefined;

    const totalKm = lapsKm + (hasWarmup ? warmupKm : 0) + (hasCooldown ? cooldownKm : 0);
    const totalSec = lapsSec + (hasWarmup ? warmupSec : 0) + (hasCooldown ? cooldownSec : 0);
    const avgPace = totalKm > 0 ? totalSec / totalKm : 0;

    return {
      lapsKm,
      lapsSec,
      totalKm,
      totalSec,
      avgPace,
      fastestPace: fastestPace === Infinity ? 0 : fastestPace,
      slowestPace,
      parsedLaps,
      warmupObj,
      cooldownObj,
    };
  }, [formLaps, formWarmupDist, formWarmupUnit, formWarmupTime, formCooldownDist, formCooldownUnit, formCooldownTime]);

  const [shoes, setShoes] = useState<Shoe[]>(() => {
    try {
      const saved = localStorage.getItem('corridas_de_rua_shoes_v1');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch (e) {
      console.error(e);
    }
    return [];
  });

  useEffect(() => {
    try {
      localStorage.setItem('corridas_de_rua_shoes_v1', JSON.stringify(shoes));
    } catch (e) {
      console.error(e);
    }
  }, [shoes]);

  const [formShoeId, setFormShoeId] = useState('');
  const [formStartTime, setFormStartTime] = useState('');
  const [formPlanWorkoutId, setFormPlanWorkoutId] = useState('');
  const [dismissedPlanAlert, setDismissedPlanAlert] = useState(false);

  const planSync = useMemo(() => {
    return evaluatePlanSync(trainingPlan, runs, getLocalTodayStr());
  }, [trainingPlan, runs]);

  const handleToggleWorkoutComplete = (item: SyncedWorkoutItem) => {
    if (!trainingPlan) return;
    const isCurrentlyDone = item.status === 'completed';
    setTrainingPlan(prev => {
      if (!prev) return prev;
      const nextWorkouts = prev.workouts.map((w, idx) => {
        if (idx !== item.index) return w;
        const stableId = getWorkoutStableId(w, idx);
        if (isCurrentlyDone) {
          return { ...w, id: stableId, completed: false, skipped: false, linkedRunId: undefined };
        }
        return { ...w, id: stableId, completed: true, skipped: false };
      });
      return {
        ...prev,
        createdAt: prev.createdAt || getLocalTodayStr(),
        workouts: nextWorkouts,
      };
    });
    if (isCurrentlyDone && item.matchedRun?.planWorkoutId === item.workoutId) {
      setRuns(prev =>
        prev.map(r => (r.id === item.matchedRun?.id ? { ...r, planWorkoutId: undefined } : r))
      );
    }
  };

  const handleToggleWorkoutSkip = (item: SyncedWorkoutItem) => {
    if (!trainingPlan) return;
    const isCurrentlySkipped = item.status === 'skipped';
    setTrainingPlan(prev => {
      if (!prev) return prev;
      const nextWorkouts = prev.workouts.map((w, idx) => {
        if (idx !== item.index) return w;
        const stableId = getWorkoutStableId(w, idx);
        if (isCurrentlySkipped) {
          return { ...w, id: stableId, skipped: false, completed: undefined };
        }
        return { ...w, id: stableId, skipped: true, completed: undefined, linkedRunId: undefined };
      });
      return {
        ...prev,
        createdAt: prev.createdAt || getLocalTodayStr(),
        workouts: nextWorkouts,
      };
    });
  };

  const handleLinkExtraRun = (runId: string, workoutId: string) => {
    if (!trainingPlan || !workoutId) return;
    setTrainingPlan(prev => {
      if (!prev) return prev;
      const nextWorkouts = prev.workouts.map((w, idx) => {
        const stableId = getWorkoutStableId(w, idx);
        if (stableId === workoutId) {
          return {
            ...w,
            id: stableId,
            linkedRunId: runId,
            completed: undefined,
            skipped: false,
          };
        }
        if (w.linkedRunId === runId) {
          return { ...w, linkedRunId: undefined };
        }
        return w;
      });
      return {
        ...prev,
        createdAt: prev.createdAt || getLocalTodayStr(),
        workouts: nextWorkouts,
      };
    });
    setRuns(prev =>
      prev.map(r => {
        if (r.id === runId) return { ...r, planWorkoutId: workoutId };
        if (r.planWorkoutId === workoutId) return { ...r, planWorkoutId: undefined };
        return r;
      })
    );
  };

  const [unlockedBadges, setUnlockedBadges] = useState<Record<string, string>>(() => {
    try {
      const saved = localStorage.getItem('corridas_de_rua_badges_v1');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
      }
    } catch (e) {
      console.error(e);
    }
    return {};
  });

  useEffect(() => {
    try {
      localStorage.setItem('corridas_de_rua_badges_v1', JSON.stringify(unlockedBadges));
    } catch (e) {
      console.error(e);
    }
  }, [unlockedBadges]);

  const hasInitializedBadgesRef = useRef(false);

  useEffect(() => {
    return initAudioUnlock();
  }, []);

  useEffect(() => {
    if (runs.length === 0) {
      hasInitializedBadgesRef.current = true;
      return;
    }
    const todayStr = getLocalTodayStr();
    const newlyUnlockedIds: string[] = [];
    for (const b of BADGE_DEFINITIONS) {
      if (!unlockedBadges[b.id] && b.check(runs)) {
        newlyUnlockedIds.push(b.id);
      }
    }
    if (newlyUnlockedIds.length > 0) {
      const shouldPlay = hasInitializedBadgesRef.current;
      setUnlockedBadges(prev => {
        let changed = false;
        const next = { ...prev };
        for (const id of newlyUnlockedIds) {
          if (!next[id]) {
            next[id] = todayStr;
            changed = true;
          }
        }
        return changed ? next : prev;
      });
      if (shouldPlay) {
        playSound('badge_unlocked');
      }
    }
    hasInitializedBadgesRef.current = true;
  }, [runs, unlockedBadges]);

  const unlockedBadgeCount = useMemo(() => {
    return BADGE_DEFINITIONS.filter(b => Boolean(unlockedBadges[b.id]) || b.check(runs)).length;
  }, [runs, unlockedBadges]);

  const shoesById = useMemo(() => {
    const map = new Map<string, Shoe>();
    shoes.forEach(s => map.set(s.id, s));
    return map;
  }, [shoes]);

  const getShoeLabel = (shoeId?: string): string | undefined => {
    if (!shoeId) return undefined;
    const s = shoesById.get(shoeId);
    if (!s) return undefined;
    return s.nickname ? `${s.brand} ${s.name} (${s.nickname})` : `${s.brand} ${s.name}`;
  };

  const handleSaveShoe = (shoe: Shoe) => {
    setShoes(prev => {
      const exists = prev.some(s => s.id === shoe.id);
      const base = shoe.active ? prev.map(s => ({ ...s, active: false })) : prev;
      return exists ? base.map(s => (s.id === shoe.id ? shoe : s)) : [...base, shoe];
    });
  };

  const handleDeleteShoe = (id: string) => {
    setShoes(prev => prev.filter(s => s.id !== id));
    setRuns(prev => prev.map(r => (r.shoeId === id ? { ...r, shoeId: undefined } : r)));
    if (filterShoeId === id) setFilterShoeId('all');
    if (formShoeId === id) setFormShoeId('');
  };

  const handleSetDefaultShoe = (id: string) => {
    setShoes(prev => prev.map(s => ({ ...s, active: s.id === id })));
  };

  // Modals
  const [socialShareRun, setSocialShareRun] = useState<Run | null>(null);
  const [splitsRun, setSplitsRun] = useState<Run | null>(null);
  const [isRacePredictorOpen, setIsRacePredictorOpen] = useState(false);
  const [isShoeModalOpen, setIsShoeModalOpen] = useState(false);
  const [isBadgesModalOpen, setIsBadgesModalOpen] = useState(false);

  // Filters & Search
  const [searchQuery, setSearchQuery] = useState('');
  const [filterStartDate, setFilterStartDate] = useState('');
  const [filterEndDate, setFilterEndDate] = useState('');
  const [sortOption, setSortOption] = useState<'recent' | 'distance_desc' | 'pace_asc' | 'elevation_desc'>('recent');
  const [filterShoeId, setFilterShoeId] = useState('all');
  const [showAdvancedFilters, setShowAdvancedFilters] = useState(false);

  const loadStatus = useMemo(() => {
    if (runs.length === 0) {
      return {
        ratio: 0,
        d7: 0,
        avg28: 0,
        weeksCovered: 0,
        label: 'Sem dados suficientes',
        color: 'text-slate-500 bg-slate-50 border-slate-200',
        valueColor: 'text-slate-600',
      };
    }
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const c7 = new Date(today);
    c7.setDate(today.getDate() - 7);
    const c28 = new Date(today);
    c28.setDate(today.getDate() - 28);

    let d7 = 0;
    let d28 = 0;
    let earliestIn28: number | null = null;
    runs.forEach(r => {
      const [y, m, d] = r.date.split('-').map(Number);
      const rDate = new Date(y, m - 1, d);
      if (rDate >= c7) d7 += r.distance;
      if (rDate >= c28) {
        d28 += r.distance;
        const ts = rDate.getTime();
        if (earliestIn28 === null || ts < earliestIn28) earliestIn28 = ts;
      }
    });

    if (d28 <= 0 || earliestIn28 === null) {
      return {
        ratio: 0,
        d7: 0,
        avg28: 0,
        weeksCovered: 0,
        label: 'Sem treinos nos últimos 28d',
        color: 'text-slate-500 bg-slate-50 border-slate-200',
        valueColor: 'text-slate-600',
      };
    }

    const daysCovered = Math.max(7, Math.round((today.getTime() - earliestIn28) / (24 * 60 * 60 * 1000)) + 1);
    const weeksCovered = Math.max(1, Math.min(4, Math.ceil(daysCovered / 7)));
    const avgWeekly28 = d28 / weeksCovered;
    const ratio = avgWeekly28 > 0 ? d7 / avgWeekly28 : 1.0;

    if (ratio < 0.75) {
      return {
        ratio,
        d7,
        avg28: avgWeekly28,
        weeksCovered,
        label: 'Recuperação / Baixa Carga',
        color: 'text-blue-700 bg-blue-50 border-blue-200',
        valueColor: 'text-blue-700',
      };
    } else if (ratio <= 1.3) {
      return {
        ratio,
        d7,
        avg28: avgWeekly28,
        weeksCovered,
        label: weeksCovered < 2 ? 'Base inicial (Ideal)' : 'Treino Produtivo (Ideal)',
        color: 'text-emerald-700 bg-emerald-50 border-emerald-200',
        valueColor: 'text-emerald-700',
      };
    } else {
      return {
        ratio,
        d7,
        avg28: avgWeekly28,
        weeksCovered,
        label: 'Atenção: Sobrecarga / Risco',
        color: 'text-rose-700 bg-rose-50 border-rose-200',
        valueColor: 'text-rose-700',
      };
    }
  }, [runs]);

  function calculateGapPace(paceSec: number, distanceKm: number, elevationGain?: number): number {
    if (!elevationGain || elevationGain <= 0 || distanceKm <= 0) return paceSec;
    const gradePercent = (elevationGain / (distanceKm * 1000)) * 100;
    const adjusted = paceSec * (1 - 0.035 * (gradePercent > 0 ? gradePercent : 0));
    return Math.max(120, Math.round(adjusted));
  }

  const [isGoalModalOpen, setIsGoalModalOpen] = useState(false);
  const [tempGoal, setTempGoal] = useState(monthlyGoal.toString());
  const [tempWeeklyGoal, setTempWeeklyGoal] = useState(weeklyGoal.toString());
  const [isNotificationsModalOpen, setIsNotificationsModalOpen] = useState(false);
  const [isPrivacyModalOpen, setIsPrivacyModalOpen] = useState(false);
  const [isLiveTrackerOpen, setIsLiveTrackerOpen] = useState(false);
  const [showSplash, setShowSplash] = useState(true);
  const handleFinishSplash = useCallback(() => setShowSplash(false), []);
  const [notifPrefs, setNotifPrefs] = useState<NotificationPrefs>(() => loadNotificationPrefs());
  const [isProfileModalOpen, setIsProfileModalOpen] = useState(false);
  const [athleteMeta, setAthleteMeta] = useState<AthleteMeta>(() => loadAthleteMeta());
  const [athleteAvatarUrl, setAthleteAvatarUrl] = useState<string | null>(null);
  const [stravaAthlete, setStravaAthlete] = useState<{
    id: number;
    name: string;
    avatar?: string;
  } | null>(null);

  useEffect(() => {
    let cancelled = false;
    getProfileAvatar()
      .then(url => {
        if (!cancelled) setAthleteAvatarUrl(url);
      })
      .catch(() => {
        // Ignore IndexedDB unavailability
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const [isCloudSessionActive, setIsCloudSessionActive] = useState(false);
  const [cloudSessionChecked, setCloudSessionChecked] = useState(false);
  const [requirePasswordReset, setRequirePasswordReset] = useState(false);
  const [workoutFocusState, setWorkoutFocusState] = useState<{
    open: boolean;
    loading: boolean;
    error: string | null;
    focusMode: 'trail' | 'run';
    targetRun: Run | null;
    plan: WorkoutFocusPlan | null;
  }>({
    open: false,
    loading: false,
    error: null,
    focusMode: 'run',
    targetRun: null,
    plan: null,
  });

  const handleGenerateWorkoutPlan = async (run: Run, focusMode: 'trail' | 'run') => {
    setWorkoutFocusState({
      open: true,
      loading: true,
      error: null,
      focusMode,
      targetRun: run,
      plan: null,
    });
    try {
      const resp = await fetch('/api/generate-workout-plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          run,
          focusMode,
          runs: runsRef.current,
          profile: userProfile,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        throw new Error(data?.error || 'Não foi possível gerar a instrução para este treino.');
      }
      setWorkoutFocusState(prev => ({
        ...prev,
        loading: false,
        plan: data as WorkoutFocusPlan,
      }));
    } catch (err) {
      setWorkoutFocusState(prev => ({
        ...prev,
        loading: false,
        error: err instanceof Error ? err.message : 'Erro ao conectar com o treinador IA.',
      }));
    }
  };

  const handleQuickToggleRunCategory = (runId: string) => {
    const nextRuns: Run[] = runsRef.current.map(r => {
      if (r.id !== runId) return r;
      const nextType: Run['type'] = r.type === 'Trail' ? 'Treino' : 'Trail';
      return { ...r, type: nextType, synced: false };
    });
    runsRef.current = nextRuns;
    setRuns(nextRuns);
    void syncPendingRuns();
  };

  const handleSaveAthleteMeta = (next: AthleteMeta) => {
    setAthleteMeta(next);
    saveAthleteMeta(next);
    void checkRemoteProfileSession().then((status) => {
      setIsCloudSessionActive(status.authenticated);
      setCloudSessionChecked(true);
      if (status.requirePasswordReset) {
        setRequirePasswordReset(true);
      }
    });
  };

  useEffect(() => {
    let active = true;
    const syncAndHydrate = async (firebaseEmail: string | null) => {
      await syncPendingAthleteProfile();
      const [sessionStatus, remote] = await Promise.all([
        checkRemoteProfileSession(),
        fetchRemoteAthleteProfile(),
      ]);
      if (!active) return;
      setIsCloudSessionActive(sessionStatus.authenticated);
      setCloudSessionChecked(true);
      setRequirePasswordReset(Boolean(sessionStatus.requirePasswordReset));
      if (sessionStatus.authenticated) {
        void fetchMyFriends();
      }
      if (!remote) return;
      setAthleteMeta((prev) => {
        const merged: AthleteMeta = {
          ...prev,
          name: remote.name || prev.name,
          fullName: remote.fullName || prev.fullName || '',
          birthDate: remote.birthDate || prev.birthDate || '',
          cpf: remote.cpf || prev.cpf || '',
          email: remote.email || prev.email || firebaseEmail || '',
          hasPassword: Boolean(prev.hasPassword || remote.hasPassword || hasFirebasePasswordProvider()),
          authMethod: remote.authMethod || prev.authMethod,
        };
        saveAthleteMeta(merged);
        return merged;
      });
    };

    // Hydrate immediately for Strava session users too
    void syncAndHydrate(null);

    const unsubscribe = onAuthStateChanged(auth, (firebaseUser) => {
      if (!active) return;
      void syncAndHydrate(firebaseUser?.email ?? null);
    });

    const handleOnline = () => {
      if (!active) return;
      void syncPendingAthleteProfile();
    };
    window.addEventListener('online', handleOnline);

    return () => {
      active = false;
      unsubscribe();
      window.removeEventListener('online', handleOnline);
    };
  }, []);

  useEffect(() => {
    if (!stravaAthlete) return;
    setIsCloudSessionActive(true);
    setCloudSessionChecked(true);
    void syncPendingAthleteProfile();
  }, [stravaAthlete]);

  const handleSaveAthleteAvatar = async (nextUrl: string | null) => {
    if (nextUrl) {
      await saveProfileAvatar(nextUrl);
      setAthleteAvatarUrl(nextUrl);
    } else {
      await deleteProfileAvatar();
      setAthleteAvatarUrl(null);
    }
  };

  // Automatically check deduplicated offline alerts (workout of day, shoe wear, weekly goal)
  useEffect(() => {
    if (!notifPrefs.enabled) return;
    const timer = window.setTimeout(() => {
      void checkAndFireOfflineNotifications();
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [notifPrefs, runs, shoes, trainingPlan, weeklyGoal]);

  const [deleteId, setDeleteId] = useState<string | null>(null);

  // Strava import state
  const stravaInputRef = useRef<HTMLInputElement | null>(null);
  const [stravaFeedback, setStravaFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Photos state (IndexedDB)
  const MAX_PHOTOS_PER_RUN = 12;
  const MAX_RAW_PHOTO_BYTES = 20 * 1024 * 1024;
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const [photosByRun, setPhotosByRun] = useState<Record<string, RunPhoto[]>>({});
  const [formPhotos, setFormPhotos] = useState<RunPhoto[]>([]);
  const [formRemovedPhotoIds, setFormRemovedPhotoIds] = useState<string[]>([]);
  const [isCompressingPhotos, setIsCompressingPhotos] = useState(false);
  const [photoError, setPhotoError] = useState('');
  const [includePhotosInBackup, setIncludePhotosInBackup] = useState(true);
  const [lightboxState, setLightboxState] = useState<{
    photos: RunPhoto[];
    index: number;
    title: string;
    runId?: string;
    isDraft?: boolean;
  } | null>(null);

  useEffect(() => {
    let active = true;
    getAllPhotos()
      .then(all => {
        if (active) setPhotosByRun(groupPhotosByRun(all));
      })
      .catch(err => {
        console.error('Erro ao carregar fotos:', err);
      });
    return () => {
      active = false;
    };
  }, []);

  const totalSavedPhotos = useMemo(
    () => Object.values(photosByRun).reduce((sum, list) => sum + list.length, 0),
    [photosByRun]
  );

  const handlePhotoFilesSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files ? Array.from(e.target.files) : [];
    if (photoInputRef.current) photoInputRef.current.value = '';
    if (files.length === 0) return;

    setPhotoError('');
    const remaining = MAX_PHOTOS_PER_RUN - formPhotos.length;
    if (remaining <= 0) {
      setPhotoError(`Limite de ${MAX_PHOTOS_PER_RUN} fotos por corrida atingido.`);
      return;
    }

    const filesToProcess = files.slice(0, remaining);
    const skippedLimit = files.length - filesToProcess.length;

    setIsCompressingPhotos(true);
    try {
      const created: RunPhoto[] = [];
      let skippedInvalid = 0;
      let skippedTooLarge = 0;
      const baseTime = Date.now();

      for (let i = 0; i < filesToProcess.length; i++) {
        const file = filesToProcess[i];
        if (!file.type.startsWith('image/')) {
          skippedInvalid++;
          continue;
        }
        if (file.size > MAX_RAW_PHOTO_BYTES) {
          skippedTooLarge++;
          continue;
        }
        try {
          const dataUrl = await compressImageToDataUrl(file, 1280, 0.78);
          created.push({
            id: `${baseTime}-${i}-${Math.random().toString(36).slice(2, 8)}`,
            runId: editingId || '__draft__',
            dataUrl,
            createdAt: baseTime + i,
            name: file.name,
          });
        } catch (err) {
          console.error(err);
          skippedInvalid++;
        }
      }

      if (created.length > 0) {
        setFormPhotos(prev => [...prev, ...created]);
      }

      const warnings: string[] = [];
      if (skippedLimit > 0) warnings.push(`${skippedLimit} ignorada(s) pelo limite de ${MAX_PHOTOS_PER_RUN} fotos`);
      if (skippedInvalid > 0) warnings.push(`${skippedInvalid} arquivo(s) inválido(s)`);
      if (skippedTooLarge > 0) warnings.push(`${skippedTooLarge} acima de 20 MB`);
      if (warnings.length > 0) {
        setPhotoError(warnings.join(' · ') + '.');
      }
    } finally {
      setIsCompressingPhotos(false);
    }
  };

  const handleRemoveFormPhoto = (photoId: string) => {
    setFormPhotos(prev => prev.filter(p => p.id !== photoId));
    setFormRemovedPhotoIds(prev => (prev.includes(photoId) ? prev : [...prev, photoId]));
    setPhotoError('');
  };

  const handleDeleteSavedPhoto = async (runId: string, photoId: string) => {
    try {
      await deletePhotosByIds([photoId]);
      setPhotosByRun(prev => {
        const nextList = (prev[runId] || []).filter(p => p.id !== photoId);
        const next = { ...prev };
        if (nextList.length > 0) next[runId] = nextList;
        else delete next[runId];
        return next;
      });
      setLightboxState(prev => {
        if (!prev || prev.runId !== runId) return prev;
        const filtered = prev.photos.filter(p => p.id !== photoId);
        if (filtered.length === 0) return null;
        return { ...prev, photos: filtered, index: Math.min(prev.index, filtered.length - 1) };
      });
    } catch (err) {
      console.error(err);
    }
  };

  // Backup state
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [backupFeedback, setBackupFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [pendingBackup, setPendingBackup] = useState<{
    runs: Run[];
    monthlyGoal?: number;
    weeklyGoal?: number;
    userProfile?: UserProfile;
    trainingPlan?: TrainingPlan | null;
    archivedPlans?: ArchivedTrainingPlan[];
    shoes?: Shoe[];
    unlockedBadges?: Record<string, string>;
    photos?: RunPhoto[];
    athleteProfile?: {
      name?: string;
      showOnShareCard?: boolean;
      avatarUrl?: string;
    };
    exportedAt?: string;
  } | null>(null);

  const [historyFilter, setHistoryFilter] = useState<'Todos' | 'Longão' | 'Intervalado' | 'Prova'>('Todos');
  const [celebration, setCelebration] = useState<CelebrationPayload | null>(null);

  const computePeriodTotals = (list: Run[]) => {
    const now = new Date();
    const currentMonday = getMonday(now);
    currentMonday.setHours(0, 0, 0, 0);
    const currentYear = now.getFullYear();
    const currentMonth = now.getMonth();
    const weekKey = `${currentMonday.getFullYear()}-${String(currentMonday.getMonth() + 1).padStart(2, '0')}-${String(currentMonday.getDate()).padStart(2, '0')}`;
    const monthKey = `${currentYear}-${String(currentMonth + 1).padStart(2, '0')}`;

    let weekKm = 0;
    let monthKm = 0;
    for (const r of list) {
      const [y, m, d] = r.date.split('-').map(Number);
      const rDate = new Date(y, m - 1, d);
      const rMonday = getMonday(rDate);
      rMonday.setHours(0, 0, 0, 0);
      if (rMonday.getTime() === currentMonday.getTime()) {
        weekKm += r.distance;
      }
      if (y === currentYear && m - 1 === currentMonth) {
        monthKm += r.distance;
      }
    }
    return { weekKm, monthKm, weekKey, monthKey };
  };

  const checkGoalCelebration = (
    prevRuns: Run[],
    nextRuns: Run[],
    prevWeekly: number,
    nextWeekly: number,
    prevMonthly: number,
    nextMonthly: number
  ) => {
    const prev = computePeriodTotals(prevRuns);
    const next = computePeriodTotals(nextRuns);

    let celebrated: string[] = [];
    try {
      const raw = localStorage.getItem('corridas_de_rua_celebrated_v1');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) celebrated = parsed;
      }
    } catch {
      celebrated = [];
    }
    const celebratedSet = new Set(celebrated);

    const wId = `week:${next.weekKey}:${nextWeekly}`;
    const mId = `month:${next.monthKey}:${nextMonthly}`;

    const crossedWeekly = prevWeekly > 0 && prev.weekKm < prevWeekly && nextWeekly > 0 && next.weekKm >= nextWeekly;
    const crossedMonthly = prevMonthly > 0 && prev.monthKm < prevMonthly && nextMonthly > 0 && next.monthKm >= nextMonthly;

    const hitWeekly = nextWeekly > 0 && next.weekKm >= nextWeekly && (crossedWeekly || !celebratedSet.has(wId));
    const hitMonthly = nextMonthly > 0 && next.monthKm >= nextMonthly && (crossedMonthly || !celebratedSet.has(mId));

    if (!hitWeekly && !hitMonthly) return;

    if (hitWeekly) celebratedSet.add(wId);
    if (hitMonthly) celebratedSet.add(mId);
    try {
      const arr = Array.from(celebratedSet).slice(-40);
      localStorage.setItem('corridas_de_rua_celebrated_v1', JSON.stringify(arr));
    } catch {
      // Ignore storage quota issues
    }

    const kind: CelebrationPayload['kind'] = hitWeekly && hitMonthly ? 'both' : hitWeekly ? 'weekly' : 'monthly';
    setCelebration({
      kind,
      weekKm: next.weekKm,
      weeklyGoal: nextWeekly,
      monthKm: next.monthKm,
      monthlyGoal: nextMonthly,
    });
  };

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const paceCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const handleStravaFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files ? Array.from(e.target.files) : [];
    if (stravaInputRef.current) {
      stravaInputRef.current.value = '';
    }
    if (fileList.length === 0) return;

    try {
      const importedCandidates: Run[] = [];
      let skippedNonRun = 0;
      let skippedInvalid = 0;
      let hasGarmin = false;
      let hasStrava = false;

      for (const file of fileList) {
        const lowerName = file.name.toLowerCase();

        if (lowerName.endsWith('.fit')) {
          hasGarmin = true;
          const buffer = await file.arrayBuffer();
          const result = await parseGarminFit(buffer, file.name);
          importedCandidates.push(...result.runs.map(r => ({ ...r, source: 'fit' as const })));
          skippedNonRun += result.skippedNonRun;
          skippedInvalid += result.skippedInvalid;
        } else if (lowerName.endsWith('.tcx')) {
          hasGarmin = true;
          const content = await file.text();
          const result = parseGarminTcx(content, file.name);
          importedCandidates.push(...result.runs.map(r => ({ ...r, source: 'tcx' as const })));
          skippedNonRun += result.skippedNonRun;
          skippedInvalid += result.skippedInvalid;
        } else if (lowerName.endsWith('.gpx')) {
          hasStrava = true;
          const content = await file.text();
          const result = parseStravaGpx(content, file.name);
          importedCandidates.push(...result.runs.map(r => ({ ...r, source: 'gpx' as const })));
          skippedNonRun += result.skippedNonRun;
          skippedInvalid += result.skippedInvalid;
        } else if (lowerName.endsWith('.csv')) {
          hasStrava = true;
          const content = await file.text();
          const result = parseStravaCsv(content);
          importedCandidates.push(...result.runs.map(r => ({ ...r, source: 'csv' as const })));
          skippedNonRun += result.skippedNonRun;
          skippedInvalid += result.skippedInvalid;
        } else {
          skippedInvalid++;
        }
      }

      if (importedCandidates.length === 0) {
        const detail =
          skippedNonRun > 0
            ? ` (${skippedNonRun} atividade${skippedNonRun === 1 ? '' : 's'} que não era corrida ignorada${skippedNonRun === 1 ? '' : 's'})`
            : '';
        setStravaFeedback({
          type: 'error',
          text: `Nenhuma corrida válida encontrada no arquivo${detail}. Envie arquivos .fit / .tcx (Garmin) ou .gpx / activities.csv (Strava).`,
        });
        return;
      }

      const nextRuns = [...runs];
      const existingIds = new Set(nextRuns.map((r) => r.id));
      const uniqueNew: Run[] = [];
      let duplicates = 0;
      let enrichedCount = 0;
      let firstDuplicateLabel = '';

      const findMatchingDuplicateIndex = (candidate: Run, list: Run[]): number => {
        for (let i = 0; i < list.length; i++) {
          const r = list[i];
          if (r.id === candidate.id) return i;
          if (isDuplicateRunUtcTolerance(r, candidate)) return i;
        }
        return -1;
      };

      for (const cand of importedCandidates) {
        const dupInExistingIdx = findMatchingDuplicateIndex(cand, nextRuns);
        if (dupInExistingIdx !== -1) {
          duplicates++;
          const existing = nextRuns[dupInExistingIdx];
          if (!firstDuplicateLabel) {
            const [y, m, d] = existing.date.split('-');
            firstDuplicateLabel = `${d}/${m}/${y}${existing.startTime ? ` às ${existing.startTime}` : ''}`;
          }
          // Enrich missing telemetry fields on the existing run without duplicating volume
          const enriched: Run = {
            ...existing,
            elevationGain: existing.elevationGain ?? cand.elevationGain,
            avgHr: existing.avgHr ?? cand.avgHr,
            maxHr: existing.maxHr ?? cand.maxHr,
            avgCadence: existing.avgCadence ?? cand.avgCadence,
            maxCadence: existing.maxCadence ?? cand.maxCadence,
            avgWatts: existing.avgWatts ?? cand.avgWatts,
            summaryPolyline: existing.summaryPolyline ?? cand.summaryPolyline,
            laps: existing.laps?.length ? existing.laps : cand.laps,
            warmup: existing.warmup ?? cand.warmup,
            cooldown: existing.cooldown ?? cand.cooldown,
            notes: existing.notes || cand.notes,
            synced: false,
          };
          const wasEnriched =
            enriched.elevationGain !== existing.elevationGain ||
            enriched.avgHr !== existing.avgHr ||
            enriched.maxHr !== existing.maxHr ||
            enriched.avgCadence !== existing.avgCadence ||
            enriched.avgWatts !== existing.avgWatts ||
            enriched.summaryPolyline !== existing.summaryPolyline ||
            enriched.notes !== existing.notes;
          if (wasEnriched) {
            nextRuns[dupInExistingIdx] = enriched;
            enrichedCount++;
          }
          continue;
        }
        if (existingIds.has(cand.id) || findMatchingDuplicateIndex(cand, uniqueNew) !== -1) {
          duplicates++;
          continue;
        }
        existingIds.add(cand.id);
        uniqueNew.push(cand);
      }

      if (uniqueNew.length > 0 || enrichedCount > 0) {
        const unsyncedNew = uniqueNew.map(r => ({ ...r, synced: false }));
        const merged = [...nextRuns, ...unsyncedNew].sort((a, b) => b.date.localeCompare(a.date));
        runsRef.current = merged;
        setRuns(merged);
        void syncPendingRuns();
        if (uniqueNew.length > 0) {
          checkGoalCelebration(runs, merged, weeklyGoal, weeklyGoal, monthlyGoal, monthlyGoal);
          trackEvent('strava_imported', { count: uniqueNew.length });
        }
      }

      const extras: string[] = [];
      if (duplicates > 0) {
        extras.push(
          duplicates === 1 && firstDuplicateLabel
            ? `Treino já cadastrado em ${firstDuplicateLabel}`
            : `${duplicates} já existiam`
        );
      }
      if (enrichedCount > 0) {
        extras.push(`${enrichedCount} enriquecido${enrichedCount === 1 ? '' : 's'} com metadados`);
      }
      if (skippedNonRun > 0) extras.push(`${skippedNonRun} não-corrida ignorada${skippedNonRun === 1 ? '' : 's'}`);
      if (skippedInvalid > 0) extras.push(`${skippedInvalid} inválida${skippedInvalid === 1 ? '' : 's'}`);

      const sourceLabel =
        hasGarmin && hasStrava
          ? 'do Garmin / Strava'
          : hasGarmin
            ? 'do Garmin'
            : 'do Strava';

      if (uniqueNew.length === 0) {
        setStravaFeedback({
          type: 'success',
          text:
            duplicates === 1 && firstDuplicateLabel
              ? `Treino já cadastrado em ${firstDuplicateLabel}${enrichedCount > 0 ? ' (metadados faltantes atualizados sem duplicar volume).' : '.'}`
              : `Nenhuma corrida nova: todas já estavam no seu diário${extras.length ? ` (${extras.join(' · ')})` : ''}.`,
        });
      } else {
        setStravaFeedback({
          type: 'success',
          text: `${uniqueNew.length} ${uniqueNew.length === 1 ? 'corrida importada' : 'corridas importadas'} ${sourceLabel}${extras.length ? ` (${extras.join(' · ')})` : ''}!`,
        });
      }
    } catch (err) {
      console.error(err);
      setStravaFeedback({
        type: 'error',
        text: 'Erro ao processar o arquivo. Verifique se o arquivo está íntegro (.fit, .tcx, .gpx ou .csv).',
      });
    }
  };

  const toRunStartUtcMs = (dateStr: string, startTime?: string): { utcMs: number | null; hasTime: boolean } => {
    const dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec((dateStr || '').trim());
    if (!dm) return { utcMs: null, hasTime: false };
    const tm = /^(\d{2}):(\d{2})/.exec((startTime || '').trim());
    if (tm) {
      return {
        utcMs: Date.UTC(Number(dm[1]), Number(dm[2]) - 1, Number(dm[3]), Number(tm[1]), Number(tm[2]), 0),
        hasTime: true,
      };
    }
    return {
      utcMs: Date.UTC(Number(dm[1]), Number(dm[2]) - 1, Number(dm[3]), 0, 0, 0),
      hasTime: false,
    };
  };

  const isDuplicateRunUtcTolerance = (
    a: { date: string; startTime?: string; distance: number; timeSeconds: number },
    b: { date: string; startTime?: string; distance: number; timeSeconds: number }
  ): boolean => {
    const maxDist = Math.max(a.distance, b.distance);
    if (maxDist <= 0 || Math.abs(a.distance - b.distance) / maxDist > 0.1) return false;

    const utcA = toRunStartUtcMs(a.date, a.startTime);
    const utcB = toRunStartUtcMs(b.date, b.startTime);
    if (utcA.utcMs === null || utcB.utcMs === null) return false;

    // Primary rule: ±5 minutes (300,000 ms) UTC + ±10% distance tolerance
    if (utcA.hasTime && utcB.hasTime) {
      return Math.abs(utcA.utcMs - utcB.utcMs) <= 300_000;
    }

    // Fallback when startTime is missing: same date + ±10% distance + ±5% duration
    if (a.date === b.date) {
      const maxTime = Math.max(a.timeSeconds, b.timeSeconds);
      return maxTime > 0 && Math.abs(a.timeSeconds - b.timeSeconds) / maxTime <= 0.05;
    }
    return false;
  };

  const isSameRunByDayAndTime = (local: Run, strava: SyncedStravaRun): boolean => {
    return isDuplicateRunUtcTolerance(local, strava);
  };

  const handleStravaApiRunsMerged = (syncedRuns: SyncedStravaRun[]): { added: number; updated: number } => {
    let added = 0;
    let updated = 0;
    const next = [...runsRef.current];
    const indexByStravaId = new Map<string, number>();

    next.forEach((r, idx) => {
      if (r.stravaActivityId) {
        indexByStravaId.set(r.stravaActivityId, idx);
      }
    });

    const mergeWithStrava = (existing: Run, sr: SyncedStravaRun, safeUrl?: string): Run => ({
      ...existing,
      date: sr.date,
      startTime: sr.startTime ?? existing.startTime,
      distance: sr.distance,
      timeSeconds: sr.timeSeconds,
      paceSeconds: sr.paceSeconds,
      type: sr.type !== 'Treino' ? sr.type : (existing.type || sr.type),
      notes: sr.notes || existing.notes,
      elevationGain: sr.elevationGain ?? existing.elevationGain,
      avgHr: sr.avgHr ?? existing.avgHr,
      maxHr: sr.maxHr ?? existing.maxHr,
      avgCadence: sr.avgCadence ?? existing.avgCadence,
      avgWatts: sr.avgWatts ?? existing.avgWatts,
      summaryPolyline: sr.summaryPolyline ?? existing.summaryPolyline,
      stravaActivityId: sr.stravaActivityId,
      stravaUrl: safeUrl,
      source: 'strava_api',
      synced: false,
    });

    for (const sr of syncedRuns) {
      const safeUrl = isSafeStravaUrl(sr.stravaUrl) ? sr.stravaUrl : undefined;
      const existingIdx = indexByStravaId.get(sr.stravaActivityId);

      if (existingIdx !== undefined) {
        const existing = next[existingIdx];
        const mergedType = sr.type !== 'Treino' ? sr.type : (existing.type || sr.type);
        const changed =
          existing.distance !== sr.distance ||
          existing.timeSeconds !== sr.timeSeconds ||
          existing.date !== sr.date ||
          existing.type !== mergedType ||
          (existing.startTime || '') !== (sr.startTime ?? existing.startTime ?? '') ||
          (existing.notes || '') !== (sr.notes || existing.notes || '') ||
          existing.elevationGain !== (sr.elevationGain ?? existing.elevationGain) ||
          existing.avgHr !== (sr.avgHr ?? existing.avgHr) ||
          existing.maxHr !== (sr.maxHr ?? existing.maxHr) ||
          existing.avgCadence !== (sr.avgCadence ?? existing.avgCadence) ||
          existing.avgWatts !== (sr.avgWatts ?? existing.avgWatts) ||
          existing.stravaUrl !== safeUrl ||
          existing.summaryPolyline !== (sr.summaryPolyline ?? existing.summaryPolyline);

        if (changed) {
          next[existingIdx] = mergeWithStrava(existing, sr, safeUrl);
          updated++;
        }
        continue;
      }

      // Match existing local run on the same day and same time — replace with Strava data.
      // Runs on different days or different times are kept separately.
      const matchIdx = next.findIndex(r => !r.stravaActivityId && isSameRunByDayAndTime(r, sr));
      if (matchIdx !== -1) {
        next[matchIdx] = mergeWithStrava(next[matchIdx], sr, safeUrl);
        indexByStravaId.set(sr.stravaActivityId, matchIdx);
        updated++;
        continue;
      }

      next.push({
        id: sr.id || `strava-${sr.stravaActivityId}`,
        date: sr.date,
        startTime: sr.startTime,
        distance: sr.distance,
        timeSeconds: sr.timeSeconds,
        paceSeconds: sr.paceSeconds,
        type: sr.type,
        notes: sr.notes,
        elevationGain: sr.elevationGain,
        avgHr: sr.avgHr,
        maxHr: sr.maxHr,
        avgCadence: sr.avgCadence,
        avgWatts: sr.avgWatts,
        summaryPolyline: sr.summaryPolyline,
        stravaActivityId: sr.stravaActivityId,
        stravaUrl: safeUrl,
        source: 'strava_api',
        synced: false,
      });
      indexByStravaId.set(sr.stravaActivityId, next.length - 1);
      added++;
    }

    if (added > 0 || updated > 0) {
      const sorted = next.sort((a, b) => {
        const dateCmp = b.date.localeCompare(a.date);
        if (dateCmp !== 0) return dateCmp;
        return (b.startTime || '').localeCompare(a.startTime || '');
      });
      runsRef.current = sorted;
      setRuns(sorted);
      void syncPendingRuns();
    }

    if (added > 0) {
      setToast(getRandomWorkoutMessage('Sincronização Strava', added));
    }

    return { added, updated };
  };

  const handleCloudRunsMerged = (cloudRuns: CloudSyncedRun[]): { added: number; updated: number } => {
    let added = 0;
    let updated = 0;
    const next = [...runsRef.current];
    const indexById = new Map<string, number>();
    next.forEach((r, idx) => indexById.set(r.id, idx));

    for (const cr of cloudRuns) {
      const existingIdx = indexById.get(cr.id);
      const safeStravaUrl = cr.stravaUrl && isSafeStravaUrl(cr.stravaUrl) ? cr.stravaUrl : undefined;
      const mapped: Run = {
        id: cr.id,
        date: cr.date,
        startTime: cr.startTime || undefined,
        distance: cr.distance,
        timeSeconds: cr.timeSeconds,
        paceSeconds: cr.paceSeconds,
        type: cr.type,
        notes: cr.notes || undefined,
        elevationGain: cr.elevationGain ?? undefined,
        temperature: cr.temperature ?? undefined,
        weather: cr.weather ?? undefined,
        avgHr: cr.avgHr ?? undefined,
        maxHr: cr.maxHr ?? undefined,
        avgCadence: cr.avgCadence ?? undefined,
        maxCadence: cr.maxCadence ?? undefined,
        avgWatts: cr.avgWatts ?? undefined,
        gapPaceSeconds: cr.gapPaceSeconds ?? undefined,
        laps: cr.laps ?? undefined,
        warmup: cr.warmup ?? undefined,
        cooldown: cr.cooldown ?? undefined,
        shoeId: cr.shoeId || undefined,
        planWorkoutId: cr.planWorkoutId || undefined,
        stravaActivityId: cr.stravaActivityId || undefined,
        stravaUrl: safeStravaUrl,
        summaryPolyline: cr.summaryPolyline || undefined,
        source: cr.source ?? undefined,
        synced: true,
      };
      if (existingIdx !== undefined) {
        const existing = next[existingIdx];
        if (
          existing.distance !== mapped.distance ||
          existing.timeSeconds !== mapped.timeSeconds ||
          existing.date !== mapped.date ||
          (existing.notes || '') !== (mapped.notes || '')
        ) {
          next[existingIdx] = { ...existing, ...mapped };
          updated++;
        }
      } else {
        next.push(mapped);
        indexById.set(mapped.id, next.length - 1);
        added++;
      }
    }

    if (added > 0 || updated > 0) {
      const sorted = next.sort((a, b) => {
        const dateCmp = b.date.localeCompare(a.date);
        if (dateCmp !== 0) return dateCmp;
        return (b.startTime || '').localeCompare(a.startTime || '');
      });
      runsRef.current = sorted;
      setRuns(sorted);
    }

    return { added, updated };
  };

  const handleExportBackup = () => {
    try {
      const allPhotos: RunPhoto[] = includePhotosInBackup
        ? Object.values(photosByRun).flat()
        : [];
      const payload = {
        app: 'corridas-de-rua',
        version: 3,
        exportedAt: new Date().toISOString(),
        runs: [...runs].sort((a, b) => b.date.localeCompare(a.date)),
        monthlyGoal,
        weeklyGoal,
        userProfile,
        trainingPlan,
        archivedPlans,
        shoes,
        unlockedBadges,
        athleteProfile: {
          name: athleteMeta.name,
          showOnShareCard: athleteMeta.showOnShareCard,
          ...(includePhotosInBackup && athleteAvatarUrl ? { avatarUrl: athleteAvatarUrl } : {}),
        },
        ...(includePhotosInBackup && allPhotos.length > 0 ? { photos: allPhotos } : {}),
      };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `corridas-de-rua-backup-${getLocalTodayStr()}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      const photoNote =
        includePhotosInBackup && allPhotos.length > 0
          ? ` e ${allPhotos.length} ${allPhotos.length === 1 ? 'foto' : 'fotos'}`
          : '';
      setBackupFeedback({
        type: 'success',
        text: `Backup salvo com ${runs.length} ${runs.length === 1 ? 'corrida' : 'corridas'}${photoNote}.`,
      });
      trackEvent('backup_exported', { include_photos: includePhotosInBackup });
    } catch (err) {
      console.error(err);
      setBackupFeedback({
        type: 'error',
        text: 'Não foi possível gerar o arquivo de backup neste dispositivo.',
      });
    }
  };

  const applyBackup = async (
    backup: NonNullable<typeof pendingBackup>,
    mode: 'replace' | 'merge'
  ) => {
    if (mode === 'replace') {
      const sorted = [...backup.runs].map(r => ({ ...r, synced: false })).sort((a, b) => b.date.localeCompare(a.date));
      const nextMonthly = typeof backup.monthlyGoal === 'number' && backup.monthlyGoal > 0 ? backup.monthlyGoal : monthlyGoal;
      const nextWeekly = typeof backup.weeklyGoal === 'number' && backup.weeklyGoal > 0 ? backup.weeklyGoal : weeklyGoal;
      runsRef.current = sorted;
      setRuns(sorted);
      void syncPendingRuns();
      if (typeof backup.monthlyGoal === 'number' && backup.monthlyGoal > 0) {
        setMonthlyGoal(backup.monthlyGoal);
      }
      if (typeof backup.weeklyGoal === 'number' && backup.weeklyGoal > 0) {
        setWeeklyGoal(backup.weeklyGoal);
      }
      if (backup.userProfile) {
        setUserProfile(backup.userProfile);
      }
      if (backup.trainingPlan !== undefined) {
        setTrainingPlan(backup.trainingPlan);
      }
      if (Array.isArray(backup.archivedPlans)) {
        setArchivedPlans(backup.archivedPlans.slice(0, MAX_ARCHIVED_PLANS));
      }
      if (Array.isArray(backup.shoes)) {
        setShoes(backup.shoes);
      }
      if (backup.unlockedBadges && typeof backup.unlockedBadges === 'object') {
        setUnlockedBadges(backup.unlockedBadges);
      }
      if (Array.isArray(backup.photos)) {
        try {
          await replaceAllPhotos(backup.photos);
          setPhotosByRun(groupPhotosByRun(backup.photos));
        } catch (err) {
          console.error(err);
        }
      }
      if (backup.athleteProfile) {
        const nextMeta: AthleteMeta = {
          ...athleteMeta,
          name:
            typeof backup.athleteProfile.name === 'string'
              ? backup.athleteProfile.name.trim().slice(0, 40)
              : athleteMeta.name,
          showOnShareCard:
            typeof backup.athleteProfile.showOnShareCard === 'boolean'
              ? backup.athleteProfile.showOnShareCard
              : athleteMeta.showOnShareCard,
        };
        handleSaveAthleteMeta(nextMeta);
        if (backup.athleteProfile.avatarUrl && isSafeAvatarUrl(backup.athleteProfile.avatarUrl)) {
          try {
            await handleSaveAthleteAvatar(backup.athleteProfile.avatarUrl);
          } catch (err) {
            console.error(err);
          }
        }
      }
      checkGoalCelebration(runs, sorted, weeklyGoal, nextWeekly, monthlyGoal, nextMonthly);
      const photoNote = Array.isArray(backup.photos)
        ? ` e ${backup.photos.length} ${backup.photos.length === 1 ? 'foto' : 'fotos'}`
        : '';
      setBackupFeedback({
        type: 'success',
        text: `Backup restaurado: ${sorted.length} ${sorted.length === 1 ? 'corrida' : 'corridas'}${photoNote}.`,
      });
    } else {
      const existingIds = new Set(runs.map(r => r.id));
      const newRuns = backup.runs.filter(r => !existingIds.has(r.id)).map(r => ({ ...r, synced: false }));
      const merged = [...runs, ...newRuns].sort((a, b) => {
        const dateCmp = b.date.localeCompare(a.date);
        if (dateCmp !== 0) return dateCmp;
        return (b.startTime || '').localeCompare(a.startTime || '');
      });
      runsRef.current = merged;
      setRuns(merged);
      if (newRuns.length > 0) void syncPendingRuns();
      if (Array.isArray(backup.shoes) && backup.shoes.length > 0) {
        setShoes(prev => {
          const ids = new Set(prev.map(s => s.id));
          const added = backup.shoes!.filter(s => !ids.has(s.id));
          return added.length > 0 ? [...prev, ...added] : prev;
        });
      }
      if (backup.unlockedBadges && typeof backup.unlockedBadges === 'object') {
        setUnlockedBadges(prev => ({ ...backup.unlockedBadges!, ...prev }));
      }
      if (Array.isArray(backup.archivedPlans) && backup.archivedPlans.length > 0) {
        setArchivedPlans(prev => {
          const ids = new Set(prev.map(p => p.id));
          const added = backup.archivedPlans!.filter(p => !ids.has(p.id));
          return added.length > 0 ? [...prev, ...added].slice(0, MAX_ARCHIVED_PLANS) : prev;
        });
      }
      if (Array.isArray(backup.photos) && backup.photos.length > 0) {
        try {
          await mergePhotos(backup.photos);
          const refreshed = await getAllPhotos();
          setPhotosByRun(groupPhotosByRun(refreshed));
        } catch (err) {
          console.error(err);
        }
      }
      if (newRuns.length > 0) {
        checkGoalCelebration(runs, merged, weeklyGoal, weeklyGoal, monthlyGoal, monthlyGoal);
      }
      setBackupFeedback({
        type: 'success',
        text: `Mesclagem concluída: ${newRuns.length} ${newRuns.length === 1 ? 'nova corrida adicionada' : 'novas corridas adicionadas'} (total: ${merged.length}).`,
      });
    }
    setPendingBackup(null);
  };

  const handleImportFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
    if (!file) return;

    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result || '{}'));
        if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.runs)) {
          setBackupFeedback({
            type: 'error',
            text: 'Arquivo inválido. Selecione um backup .json gerado pelo Corridas de Rua.',
          });
          return;
        }

        const validRuns: Run[] = [];
        for (const r of parsed.runs) {
          const dist = Number(r?.distance);
          const timeSec = Number(r?.timeSeconds);
          const date = typeof r?.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.date) ? r.date : '';
          if (!date || isNaN(dist) || dist <= 0 || isNaN(timeSec) || timeSec <= 0) continue;
          const type = WORKOUT_TYPES.includes(r?.type) ? r.type : 'Treino';
          const rawEle = Number(r?.elevationGain);
          const elevationGain =
            r?.elevationGain !== undefined && r?.elevationGain !== null && r?.elevationGain !== '' && !isNaN(rawEle) && rawEle >= 0 && rawEle <= 15000
              ? Math.round(rawEle)
              : undefined;
          const rawTemp = Number(r?.temperature);
          const temperature =
            r?.temperature !== undefined && r?.temperature !== null && r?.temperature !== '' && !isNaN(rawTemp) && rawTemp >= -20 && rawTemp <= 60
              ? Math.round(rawTemp * 10) / 10
              : undefined;
          const weather: WeatherCondition | undefined =
            r?.weather === 'Sol' || r?.weather === 'Chuva' || r?.weather === 'Vento' ? r.weather : undefined;
          const rawAvgHr = Number(r?.avgHr);
          const avgHr =
            r?.avgHr !== undefined && r?.avgHr !== null && r?.avgHr !== '' && !isNaN(rawAvgHr) && rawAvgHr >= 70 && rawAvgHr <= 230
              ? Math.round(rawAvgHr)
              : undefined;
          const rawMaxHr = Number(r?.maxHr);
          const maxHr =
            r?.maxHr !== undefined && r?.maxHr !== null && r?.maxHr !== '' && !isNaN(rawMaxHr) && rawMaxHr >= 80 && rawMaxHr <= 240
              ? Math.round(rawMaxHr)
              : undefined;
          const rawAvgCad = Number(r?.avgCadence);
          const avgCadence =
            r?.avgCadence !== undefined && r?.avgCadence !== null && r?.avgCadence !== '' && !isNaN(rawAvgCad) && rawAvgCad >= 80 && rawAvgCad <= 260
              ? Math.round(rawAvgCad)
              : undefined;
          const rawMaxCad = Number(r?.maxCadence);
          const maxCadence =
            r?.maxCadence !== undefined && r?.maxCadence !== null && r?.maxCadence !== '' && !isNaN(rawMaxCad) && rawMaxCad >= 80 && rawMaxCad <= 280
              ? Math.round(rawMaxCad)
              : undefined;
          const rawAvgWatts = Number(r?.avgWatts);
          const avgWatts =
            r?.avgWatts !== undefined && r?.avgWatts !== null && r?.avgWatts !== '' && !isNaN(rawAvgWatts) && rawAvgWatts >= 40 && rawAvgWatts <= 1000
              ? Math.round(rawAvgWatts)
              : undefined;
          const rawGap = Number(r?.gapPaceSeconds);
          const gapPaceSeconds =
            r?.gapPaceSeconds !== undefined && r?.gapPaceSeconds !== null && r?.gapPaceSeconds !== '' && !isNaN(rawGap) && rawGap >= 120 && rawGap <= 1800
              ? Math.round(rawGap * 10) / 10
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

          validRuns.push({
            id: typeof r?.id === 'string' && r.id ? r.id : `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            date,
            distance: dist,
            timeSeconds: timeSec,
            paceSeconds: timeSec / dist,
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
            ...(typeof r?.shoeId === 'string' && r.shoeId ? { shoeId: r.shoeId } : {}),
            ...(typeof r?.startTime === 'string' && /^\d{2}:\d{2}$/.test(r.startTime) ? { startTime: r.startTime } : {}),
            ...(typeof r?.planWorkoutId === 'string' && r.planWorkoutId ? { planWorkoutId: r.planWorkoutId } : {}),
            ...(typeof r?.stravaActivityId === 'string' && /^\d+$/.test(r.stravaActivityId) ? { stravaActivityId: r.stravaActivityId } : {}),
            ...(isSafeStravaUrl(r?.stravaUrl) ? { stravaUrl: r.stravaUrl } : {}),
            ...(typeof r?.summaryPolyline === 'string' && r.summaryPolyline ? { summaryPolyline: r.summaryPolyline } : {}),
            ...(r?.source === 'manual' ||
            r?.source === 'strava_file' ||
            r?.source === 'strava_api' ||
            r?.source === 'gps_live' ||
            r?.source === 'fit' ||
            r?.source === 'gpx' ||
            r?.source === 'tcx' ||
            r?.source === 'csv'
              ? { source: r.source }
              : {}),
          });
        }

        const validGoal = typeof parsed.monthlyGoal === 'number' && parsed.monthlyGoal > 0 ? parsed.monthlyGoal : undefined;
        const validWeeklyGoal = typeof parsed.weeklyGoal === 'number' && parsed.weeklyGoal > 0 ? parsed.weeklyGoal : undefined;
        let validProfile: UserProfile | undefined;
        if (parsed.userProfile && typeof parsed.userProfile === 'object') {
          const p = parsed.userProfile;
          const days = normalizeAvailableDays(p.availableDays, p.daysPerWeek ?? userProfile.daysPerWeek);
          validProfile = {
            age: String(p.age ?? userProfile.age),
            height: String(p.height ?? userProfile.height),
            weight: String(p.weight ?? userProfile.weight),
            level: String(p.level ?? userProfile.level),
            goal: String(p.goal ?? userProfile.goal),
            duration: p.duration === 'monthly' ? 'monthly' : 'weekly',
            daysPerWeek: String(days.length),
            availableDays: days,
          };
        }
        const validPlan: TrainingPlan | null | undefined =
          parsed.trainingPlan === null
            ? null
            : parsed.trainingPlan && Array.isArray(parsed.trainingPlan.workouts)
              ? parsed.trainingPlan
              : undefined;
        const validArchivedPlans = sanitizeArchivedPlans(parsed.archivedPlans);

        const validShoes: Shoe[] | undefined = Array.isArray(parsed.shoes)
          ? parsed.shoes
              .filter((s: any) => s && typeof s.id === 'string' && typeof s.name === 'string' && typeof s.brand === 'string')
              .map((s: any) => ({
                id: s.id,
                name: s.name,
                brand: s.brand,
                nickname: typeof s.nickname === 'string' && s.nickname.trim() ? s.nickname.trim() : undefined,
                color: typeof s.color === 'string' ? s.color : '#2563eb',
                maxKm: typeof s.maxKm === 'number' && s.maxKm > 0 ? s.maxKm : 600,
                active: Boolean(s.active),
              }))
          : undefined;

        const validBadges: Record<string, string> | undefined =
          parsed.unlockedBadges && typeof parsed.unlockedBadges === 'object' && !Array.isArray(parsed.unlockedBadges)
            ? Object.fromEntries(
                Object.entries(parsed.unlockedBadges).filter(
                  (entry): entry is [string, string] =>
                    typeof entry[0] === 'string' && typeof entry[1] === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(entry[1])
                )
              )
            : undefined;

        const validPhotos: RunPhoto[] | undefined = Array.isArray(parsed.photos)
          ? parsed.photos
              .filter(
                (p: any) =>
                  p &&
                  typeof p.id === 'string' &&
                  typeof p.runId === 'string' &&
                  typeof p.dataUrl === 'string' &&
                  /^data:image\/(jpeg|jpg|png|webp|gif);base64,/i.test(p.dataUrl)
              )
              .map((p: any) => ({
                id: p.id,
                runId: p.runId,
                dataUrl: p.dataUrl,
                createdAt: typeof p.createdAt === 'number' ? p.createdAt : Date.now(),
                ...(typeof p.name === 'string' && p.name ? { name: p.name } : {}),
              }))
          : undefined;

        const validAthleteProfile =
          parsed.athleteProfile && typeof parsed.athleteProfile === 'object'
            ? {
                ...(typeof parsed.athleteProfile.name === 'string'
                  ? { name: parsed.athleteProfile.name.trim().slice(0, 40) }
                  : {}),
                ...(typeof parsed.athleteProfile.showOnShareCard === 'boolean'
                  ? { showOnShareCard: parsed.athleteProfile.showOnShareCard }
                  : {}),
                ...(isSafeAvatarUrl(parsed.athleteProfile.avatarUrl)
                  ? { avatarUrl: parsed.athleteProfile.avatarUrl }
                  : {}),
              }
            : undefined;

        const backupObj = {
          runs: validRuns,
          monthlyGoal: validGoal,
          weeklyGoal: validWeeklyGoal,
          userProfile: validProfile,
          trainingPlan: validPlan,
          archivedPlans: validArchivedPlans,
          shoes: validShoes,
          unlockedBadges: validBadges,
          photos: validPhotos,
          athleteProfile: validAthleteProfile,
          exportedAt: typeof parsed.exportedAt === 'string' ? parsed.exportedAt : undefined,
        };

        if (runs.length > 0 && validRuns.length > 0) {
          setPendingBackup(backupObj);
        } else {
          applyBackup(backupObj, 'replace');
        }
      } catch (err) {
        console.error(err);
        setBackupFeedback({
          type: 'error',
          text: 'Erro ao ler o arquivo. Verifique se é um arquivo .json válido.',
        });
      }
    };
    reader.onerror = () => {
      setBackupFeedback({
        type: 'error',
        text: 'Falha ao abrir o arquivo selecionado.',
      });
    };
    reader.readAsText(file);
  };

  const handleDistanceChange = (val: string) => {
    setFormDistance(val);
    const dist = parseFloat(val.replace(',', '.'));
    if (dist > 0) {
      const timeSec = parseTimeToSeconds(formTime);
      const paceSec = parsePaceToSeconds(formPace);
      if (lastEditedMetricRef.current === 'pace' && paceSec > 0) {
        setFormTime(formatTime(paceSec * dist));
      } else if (timeSec > 0) {
        setFormPace(formatPaceInput(timeSec / dist));
      } else if (paceSec > 0) {
        setFormTime(formatTime(paceSec * dist));
      }
    }
  };

  const handleTimeChange = (val: string) => {
    const masked = maskDurationInput(val);
    lastEditedMetricRef.current = 'time';
    setFormTime(masked);
    const timeSec = parseTimeToSeconds(masked);
    const dist = parseFloat(formDistance.replace(',', '.'));
    if (timeSec > 0 && dist > 0) {
      setFormPace(formatPaceInput(timeSec / dist));
    }
  };

  const handlePaceChange = (val: string) => {
    const masked = maskPaceInput(val);
    lastEditedMetricRef.current = 'pace';
    setFormPace(masked);
    const paceSec = parsePaceToSeconds(masked);
    const dist = parseFloat(formDistance.replace(',', '.'));
    if (paceSec > 0 && dist > 0) {
      setFormTime(formatTime(paceSec * dist));
    }
  };

  const openAddModal = (preset?: {
    distance?: number;
    type: any;
    targetPace?: string;
    notes?: string;
    planWorkoutId?: string;
    scheduledDate?: string;
  }) => {
    setEditingId(null);
    setFormDate(preset?.scheduledDate || getLocalTodayStr());
    setIsLapMode(false);
    setFormLaps([
      { id: '1', distanceInput: '400', unit: 'm', timeInput: '' },
      { id: '2', distanceInput: '400', unit: 'm', timeInput: '' },
      { id: '3', distanceInput: '400', unit: 'm', timeInput: '' },
      { id: '4', distanceInput: '400', unit: 'm', timeInput: '' },
    ]);
    setFormWarmupDist('1000');
    setFormWarmupUnit('m');
    setFormWarmupTime('');
    setFormCooldownDist('1000');
    setFormCooldownUnit('m');
    setFormCooldownTime('');
    const presetDistance = typeof preset?.distance === 'number' && preset.distance > 0 ? preset.distance : 0;
    setFormDistance(presetDistance > 0 ? presetDistance.toString().replace('.', ',') : '');
    const presetPaceSec = preset?.targetPace ? parsePaceToSeconds(preset.targetPace) : 0;
    if (presetDistance > 0 && presetPaceSec > 0) {
      setFormPace(formatPaceInput(presetPaceSec));
      setFormTime(formatTime(presetPaceSec * presetDistance));
    } else {
      setFormTime('');
      setFormPace('');
    }
    setFormType(preset ? preset.type : 'Treino');
    setFormElevation('');
    setFormTemperature('');
    setFormWeather('');
    setFormAvgHr('');
    setFormMaxHr('');
    setFormAvgCadence('');
    setFormMaxCadence('');
    setFormAvgWatts('');
    lastEditedMetricRef.current = preset?.targetPace ? 'pace' : 'time';
    setFormNotes(preset ? preset.notes || '' : '');
    const defaultShoe = shoes.find(s => s.active);
    setFormShoeId(defaultShoe ? defaultShoe.id : '');
    setFormStartTime('');
    setFormPlanWorkoutId(preset?.planWorkoutId || '');
    setFormPhotos([]);
    setFormRemovedPhotoIds([]);
    setPhotoError('');
    setFormError('');
    setIsModalOpen(true);
  };

  const openEditModal = (run: Run) => {
    setEditingId(run.id);
    setFormDate(run.date);
    if (run.laps && run.laps.length > 0) {
      setIsLapMode(true);
      setFormLaps(run.laps.map((l, idx) => ({
        id: String(idx + 1),
        distanceInput: l.distanceKm >= 1 ? String(l.distanceKm).replace('.', ',') : String(Math.round(l.distanceKm * 1000)),
        unit: l.distanceKm >= 1 ? 'km' : 'm',
        timeInput: formatTime(l.timeSeconds),
      })));
    } else {
      setIsLapMode(false);
      setFormLaps([
        { id: '1', distanceInput: '400', unit: 'm', timeInput: '' },
        { id: '2', distanceInput: '400', unit: 'm', timeInput: '' },
      ]);
    }
    if (run.warmup) {
      setFormWarmupDist(run.warmup.distanceKm >= 1 ? String(run.warmup.distanceKm).replace('.', ',') : String(Math.round(run.warmup.distanceKm * 1000)));
      setFormWarmupUnit(run.warmup.distanceKm >= 1 ? 'km' : 'm');
      setFormWarmupTime(formatTime(run.warmup.timeSeconds));
    } else {
      setFormWarmupDist('1000');
      setFormWarmupUnit('m');
      setFormWarmupTime('');
    }
    if (run.cooldown) {
      setFormCooldownDist(run.cooldown.distanceKm >= 1 ? String(run.cooldown.distanceKm).replace('.', ',') : String(Math.round(run.cooldown.distanceKm * 1000)));
      setFormCooldownUnit(run.cooldown.distanceKm >= 1 ? 'km' : 'm');
      setFormCooldownTime(formatTime(run.cooldown.timeSeconds));
    } else {
      setFormCooldownDist('1000');
      setFormCooldownUnit('m');
      setFormCooldownTime('');
    }
    setFormDistance(run.distance.toString().replace('.', ','));
    setFormTime(formatTime(run.timeSeconds));
    setFormPace(formatPaceInput(run.paceSeconds));
    setFormType(run.type);
    setFormElevation(run.elevationGain !== undefined ? String(run.elevationGain) : '');
    setFormTemperature(run.temperature !== undefined ? String(run.temperature).replace('.', ',') : '');
    setFormWeather(run.weather || '');
    setFormAvgHr(run.avgHr !== undefined ? String(run.avgHr) : '');
    setFormMaxHr(run.maxHr !== undefined ? String(run.maxHr) : '');
    setFormAvgCadence(run.avgCadence !== undefined ? String(run.avgCadence) : '');
    setFormMaxCadence(run.maxCadence !== undefined ? String(run.maxCadence) : '');
    setFormAvgWatts(run.avgWatts !== undefined ? String(run.avgWatts) : '');
    lastEditedMetricRef.current = 'time';
    setFormNotes(run.notes || '');
    setFormShoeId(run.shoeId || '');
    setFormStartTime(run.startTime || '');
    setFormPlanWorkoutId(run.planWorkoutId || '');
    setFormPhotos(photosByRun[run.id] ? [...photosByRun[run.id]] : []);
    setFormRemovedPhotoIds([]);
    setPhotoError('');
    setFormError('');
    setIsModalOpen(true);
  };

  const handleSaveRun = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');

    if (!formDate) {
      setFormError('Informe a data da corrida.');
      return;
    }

    if (formStartTime.trim()) {
      const timeMatch = formStartTime.match(/^(\d{2}):(\d{2})$/);
      const hh = timeMatch ? Number(timeMatch[1]) : -1;
      const mm = timeMatch ? Number(timeMatch[2]) : -1;
      if (!timeMatch || hh < 0 || hh > 23 || mm < 0 || mm > 59) {
        setFormError('Horário inválido. Digite 4 números no formato 24h (ex: 0530 para 05:30).');
        return;
      }
    }

    let dist = 0;
    let timeSec = 0;
    let paceSec = 0;
    let validLaps: Array<{ distanceKm: number; timeSeconds: number; paceSeconds: number }> | undefined;
    let validWarmup: { distanceKm: number; timeSeconds: number } | undefined;
    let validCooldown: { distanceKm: number; timeSeconds: number } | undefined;

    if (isLapMode) {
      if (lapSummary.parsedLaps.length === 0 || lapSummary.totalKm <= 0 || lapSummary.totalSec <= 0) {
        setFormError('Adicione ao menos um tiro ou volta com distância e tempo válidos.');
        return;
      }
      dist = lapSummary.totalKm;
      timeSec = lapSummary.totalSec;
      paceSec = lapSummary.avgPace;
      validLaps = lapSummary.parsedLaps;
      validWarmup = lapSummary.warmupObj;
      validCooldown = lapSummary.cooldownObj;
    } else {
      dist = parseFloat(formDistance.replace(',', '.'));
      if (isNaN(dist) || dist <= 0 || dist > 250) {
        setFormError('Informe uma distância válida (maior que 0 e até 250 km).');
        return;
      }

      timeSec = parseTimeToSeconds(formTime);
      paceSec = parsePaceToSeconds(formPace);

      if (formTime.trim() && timeSec <= 0) {
        setFormError('Tempo inválido. Digite apenas os números (ex: 2530 → 25:30 ou 11500 → 1:15:00).');
        return;
      }
      if (formPace.trim() && paceSec <= 0) {
        setFormError('Pace inválido. Digite apenas os números (ex: 506 → 5:06).');
        return;
      }

      if (timeSec <= 0 && paceSec > 0) {
        timeSec = Math.round(paceSec * dist);
      } else if (timeSec > 0) {
        paceSec = timeSec / dist;
      }

      if (timeSec <= 0 || paceSec <= 0) {
        setFormError('Informe o tempo total ou o pace para prosseguir.');
        return;
      }
      if (paceSec < 120 || paceSec > 1800) {
        setFormError('Verifique a distância e o tempo: o pace calculado está fora da faixa realista (2:00 a 30:00 min/km).');
        return;
      }
    }

    let elevationGain: number | undefined;
    if (formElevation.trim()) {
      const eleVal = parseFloat(formElevation.replace(',', '.'));
      if (isNaN(eleVal) || eleVal < 0 || eleVal > 15000) {
        setFormError('Informe um ganho de elevação válido (0 a 15000 m).');
        return;
      }
      elevationGain = Math.round(eleVal);
    }

    let temperature: number | undefined;
    if (formTemperature.trim()) {
      const tempVal = parseFloat(formTemperature.replace(',', '.'));
      if (isNaN(tempVal) || tempVal < -20 || tempVal > 60) {
        setFormError('Informe uma temperatura válida (-20 a 60 °C).');
        return;
      }
      temperature = Math.round(tempVal * 10) / 10;
    }

    let avgHr: number | undefined;
    if (formAvgHr.trim()) {
      const val = parseFloat(formAvgHr.replace(',', '.'));
      if (isNaN(val) || val < 70 || val > 230) {
        setFormError('Informe uma FC média válida (70 a 230 bpm).');
        return;
      }
      avgHr = Math.round(val);
    }

    let maxHr: number | undefined;
    if (formMaxHr.trim()) {
      const val = parseFloat(formMaxHr.replace(',', '.'));
      if (isNaN(val) || val < 80 || val > 240) {
        setFormError('Informe uma FC máxima válida (80 a 240 bpm).');
        return;
      }
      maxHr = Math.round(val);
    }

    if (avgHr !== undefined && maxHr !== undefined && maxHr < avgHr) {
      setFormError('A FC máxima deve ser maior ou igual à FC média.');
      return;
    }

    let avgCadence: number | undefined;
    if (formAvgCadence.trim()) {
      const val = parseFloat(formAvgCadence.replace(',', '.'));
      if (isNaN(val) || val < 80 || val > 260) {
        setFormError('Informe uma cadência média válida (80 a 260 spm).');
        return;
      }
      avgCadence = Math.round(val);
    }

    let maxCadence: number | undefined;
    if (formMaxCadence.trim()) {
      const val = parseFloat(formMaxCadence.replace(',', '.'));
      if (isNaN(val) || val < 80 || val > 280) {
        setFormError('Informe uma cadência máxima válida (80 a 280 spm).');
        return;
      }
      maxCadence = Math.round(val);
    }

    if (avgCadence !== undefined && maxCadence !== undefined && maxCadence < avgCadence) {
      setFormError('A cadência máxima deve ser maior ou igual à cadência média.');
      return;
    }

    let avgWatts: number | undefined;
    if (formAvgWatts.trim()) {
      const val = parseFloat(formAvgWatts.replace(',', '.'));
      if (isNaN(val) || val < 40 || val > 1000) {
        setFormError('Informe uma potência média válida (40 a 1000 W).');
        return;
      }
      avgWatts = Math.round(val);
    }

    const computedGapPace =
      elevationGain !== undefined && elevationGain > 0 && dist > 0
        ? Math.round(calculateGapPace(paceSec, dist, elevationGain) * 10) / 10
        : undefined;

    const newRun: Run = {
      id: editingId || Date.now().toString(),
      date: formDate,
      distance: dist,
      timeSeconds: timeSec,
      paceSeconds: paceSec,
      type: formType,
      notes: formNotes.trim() || undefined,
      ...(elevationGain !== undefined ? { elevationGain } : {}),
      ...(temperature !== undefined ? { temperature } : {}),
      ...(formWeather ? { weather: formWeather } : {}),
      ...(avgHr !== undefined ? { avgHr } : {}),
      ...(maxHr !== undefined ? { maxHr } : {}),
      ...(avgCadence !== undefined ? { avgCadence } : {}),
      ...(maxCadence !== undefined ? { maxCadence } : {}),
      ...(avgWatts !== undefined ? { avgWatts } : {}),
      ...(computedGapPace !== undefined ? { gapPaceSeconds: computedGapPace } : {}),
      ...(validLaps && validLaps.length > 0 ? { laps: validLaps } : {}),
      ...(validWarmup ? { warmup: validWarmup } : {}),
      ...(validCooldown ? { cooldown: validCooldown } : {}),
      ...(formShoeId ? { shoeId: formShoeId } : {}),
      ...(formStartTime && /^\d{2}:\d{2}$/.test(formStartTime) ? { startTime: formStartTime } : {}),
      ...(formPlanWorkoutId ? { planWorkoutId: formPlanWorkoutId } : {}),
      synced: false,
    };

    const updated = editingId
      ? runs.map(r => r.id === editingId ? newRun : r)
      : [newRun, ...runs];
    updated.sort((a, b) => b.date.localeCompare(a.date));

    const photosToPersist = formPhotos.map(p => ({ ...p, runId: newRun.id }));
    const existingIds = new Set((photosByRun[newRun.id] || []).map(p => p.id));
    const newPhotosToSave = photosToPersist.filter(p => !existingIds.has(p.id));
    try {
      if (newPhotosToSave.length > 0) {
        await savePhotos(newPhotosToSave);
      }
      if (formRemovedPhotoIds.length > 0) {
        await deletePhotosByIds(formRemovedPhotoIds);
      }
      setPhotosByRun(prev => {
        const next = { ...prev };
        if (photosToPersist.length > 0) next[newRun.id] = photosToPersist;
        else delete next[newRun.id];
        return next;
      });
    } catch (err) {
      console.error(err);
      if (newPhotosToSave.length > 0 || formRemovedPhotoIds.length > 0) {
        setFormError('Corrida não pôde salvar as fotos neste navegador. Tente menos fotos ou libere espaço.');
        return;
      }
    }

    runsRef.current = updated;
    setRuns(updated);
    if (typeof window !== 'undefined' && window.navigator.onLine) {
      void syncPendingRuns();
    }

    // Explicitly link the workout in the training plan when registered from a plan card
    if (formPlanWorkoutId && trainingPlan) {
      setTrainingPlan(prev => {
        if (!prev) return prev;
        let touched = false;
        const nextWorkouts = prev.workouts.map((w, idx) => {
          const stableId = getWorkoutStableId(w, idx);
          if (stableId === formPlanWorkoutId) {
            touched = true;
            return { ...w, id: stableId, linkedRunId: newRun.id, completed: undefined, skipped: false };
          }
          return w;
        });
        return touched
          ? { ...prev, createdAt: prev.createdAt || getLocalTodayStr(), workouts: nextWorkouts }
          : prev;
      });
    }

    setFormPlanWorkoutId('');
    setIsModalOpen(false);
    setToast(getRandomWorkoutMessage(newRun.type));
    checkGoalCelebration(runs, updated, weeklyGoal, weeklyGoal, monthlyGoal, monthlyGoal);
    trackEvent('run_saved', {
      mode: editingId ? 'edit' : 'create',
      workout_type: formType,
      has_laps: Boolean(newRun.laps && newRun.laps.length > 0),
      has_photos: formPhotos.length > 0,
    });
  };

  const handleSaveLiveRun = (liveRun: Run) => {
    const computedGap =
      liveRun.gapPaceSeconds ??
      (liveRun.elevationGain && liveRun.elevationGain > 0
        ? calculateGapPace(liveRun.paceSeconds, liveRun.distance, liveRun.elevationGain)
        : undefined);
    const newRun: Run = {
      ...liveRun,
      ...(computedGap !== undefined ? { gapPaceSeconds: computedGap } : {}),
      synced: false,
    };
    const updated = [newRun, ...runs].sort((a, b) => b.date.localeCompare(a.date));
    runsRef.current = updated;
    setRuns(updated);
    if (typeof window !== 'undefined' && window.navigator.onLine) {
      void syncPendingRuns();
    }
    setIsLiveTrackerOpen(false);
    setToast(getRandomWorkoutMessage(newRun.type));
    checkGoalCelebration(runs, updated, weeklyGoal, weeklyGoal, monthlyGoal, monthlyGoal);
    trackEvent('run_saved', {
      mode: 'gps_live',
      workout_type: newRun.type,
      has_laps: Boolean(newRun.laps && newRun.laps.length > 0),
      has_photos: false,
    });
  };

  const confirmDelete = async (id: string) => {
    const remaining = runs.filter(r => r.id !== id);
    runsRef.current = remaining;
    setRuns(remaining);
    void deleteSyncedRun(id);
    setSelectedPlanRunIds(prev => prev.filter(runId => runId !== id));
    setDeleteId(null);
    if (trainingPlan?.workouts?.some(w => w.linkedRunId === id)) {
      setTrainingPlan(prev => {
        if (!prev) return prev;
        return {
          ...prev,
          workouts: prev.workouts.map(w =>
            w.linkedRunId === id ? { ...w, linkedRunId: undefined } : w
          ),
        };
      });
    }
    if (photosByRun[id]?.length) {
      try {
        await deletePhotosByRunId(id);
      } catch (err) {
        console.error(err);
      }
      setPhotosByRun(prev => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
    }
  };

  const togglePlanRunId = (runId: string) => {
    setSelectedPlanRunIds(prev =>
      prev.includes(runId) ? prev.filter(id => id !== runId) : [...prev, runId]
    );
    setAiError('');
  };

  const selectAllPlanRuns = () => {
    setSelectedPlanRunIds(runs.map(r => r.id));
    setAiError('');
  };

  const clearPlanRunSelection = () => {
    setSelectedPlanRunIds([]);
    setAiError('');
  };

  const selectPlanRunsLast4Weeks = () => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const cutoff = new Date(today);
    cutoff.setDate(today.getDate() - 28);
    const ids = runs
      .filter(r => {
        const [y, m, d] = r.date.split('-').map(Number);
        const dt = new Date(y, m - 1, d);
        return dt >= cutoff;
      })
      .map(r => r.id);
    setSelectedPlanRunIds(ids);
    setAiError('');
  };

  const selectPlanRunsKeyWorkouts = () => {
    const ids = runs
      .filter(
        r =>
          r.type === 'Intervalado' ||
          r.type === 'Prova' ||
          r.type === 'Ritmo' ||
          r.type === 'Longão'
      )
      .map(r => r.id);
    setSelectedPlanRunIds(ids);
    setAiError('');
  };

  const handleOpenCoachWithSelection = (forceSelectMode = true) => {
    if (forceSelectMode) {
      setPlanRunSelectionMode('selected');
      setSelectedPlanRunIds(prev => prev.filter(id => runs.some(r => r.id === id)));
    }
    setHistorySelectionMode(false);
    setActiveTab('coach');
    setTimeout(() => {
      coachFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);
  };

  const handleGeneratePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    setAiError('');

    const sortedHistory = [...runs].sort((a, b) => b.date.localeCompare(a.date));
    const selectedSet = new Set(selectedPlanRunIds);
    const runsToSend =
      planRunSelectionMode === 'selected'
        ? sortedHistory.filter(r => selectedSet.has(r.id))
        : sortedHistory;

    if (planRunSelectionMode === 'selected' && runsToSend.length === 0) {
      setAiError(t('coach.minSelectedError'));
      return;
    }

    setIsGenerating(true);

    try {
      const res = await fetch('/api/generate-plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...userProfile,
          availableDays: normalizeAvailableDays(userProfile.availableDays, userProfile.daysPerWeek),
          daysPerWeek: String(normalizeAvailableDays(userProfile.availableDays, userProfile.daysPerWeek).length),
          language: currentLang,
          runs: runsToSend,
          selectionMode: planRunSelectionMode,
          totalAvailableRuns: sortedHistory.length,
          installation_id: getOrCreateInstallationId() || undefined,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || t('coach.generateError'));
      }

      const stamp = Date.now();
      const stampedPlan: TrainingPlan = {
        ...data,
        createdAt: getLocalTodayStr(),
        workouts: Array.isArray(data.workouts)
          ? data.workouts.map((w: GeneratedWorkout, idx: number) => ({
              ...w,
              id: w.id || `w-${stamp}-${idx}`,
            }))
          : [],
      };
      // Automatically archive the previous active plan before switching to the new goal
      const hadPreviousPlan = Boolean(trainingPlan);
      if (trainingPlan) {
        const entry = createArchivedPlanEntry(trainingPlan, {
          goal: trainingPlan.analysis?.detectedGoal || userProfile.goal,
          duration: userProfile.duration,
          level: userProfile.level,
          completedCount: planSync?.completedCount,
        });
        setArchivedPlans(prev => [entry, ...prev].slice(0, MAX_ARCHIVED_PLANS));
      }
      setTrainingPlan(stampedPlan);
      setDismissedPlanAlert(false);
      if (hadPreviousPlan) {
        setToast({
          title: 'Planilha anterior arquivada',
          message: 'Sua planilha anterior foi salva em Planilhas Arquivadas para você consultar quando quiser.',
          icon: 'trophy',
        });
      }
      trackEvent('plan_generated', {
        duration: userProfile.duration,
        selection_mode: planRunSelectionMode,
        runs_count: runsToSend.length,
      });
    } catch (err: any) {
      console.error(err);
      setAiError(err.message || t('coach.connectionError'));
    } finally {
      setIsGenerating(false);
    }
  };

  const handleArchiveCurrentPlan = () => {
    if (!trainingPlan) return;
    const entry = createArchivedPlanEntry(trainingPlan, {
      goal: trainingPlan.analysis?.detectedGoal || userProfile.goal,
      duration: userProfile.duration,
      level: userProfile.level,
      completedCount: planSync?.completedCount,
    });
    setArchivedPlans(prev => [entry, ...prev].slice(0, MAX_ARCHIVED_PLANS));
    setTrainingPlan(null);
    setDismissedPlanAlert(false);
    setToast({
      title: 'Planilha arquivada',
      message: 'Você pode consultá-la ou reativá-la a qualquer momento em Planilhas Arquivadas.',
      icon: 'trophy',
    });
  };

  const handleRestoreArchivedPlan = (archivedId: string) => {
    const target = archivedPlans.find(p => p.id === archivedId);
    if (!target) return;
    setArchivedPlans(prev => {
      const remaining = prev.filter(p => p.id !== archivedId);
      if (trainingPlan) {
        const entry = createArchivedPlanEntry(trainingPlan, {
          goal: trainingPlan.analysis?.detectedGoal || userProfile.goal,
          duration: userProfile.duration,
          level: userProfile.level,
          completedCount: planSync?.completedCount,
        });
        return [entry, ...remaining].slice(0, MAX_ARCHIVED_PLANS);
      }
      return remaining;
    });
    setTrainingPlan(target.plan);
    setDismissedPlanAlert(false);
    setToast({
      title: 'Planilha reativada',
      message: `"${target.plan.title}" agora é sua planilha ativa.`,
      icon: 'sparkles',
    });
  };

  const handleDeleteArchivedPlan = (archivedId: string) => {
    setArchivedPlans(prev => prev.filter(p => p.id !== archivedId));
  };

  const segmentedStats = useMemo(() => {
    if (runs.length > 0) {
      return computeSegmentedMonthlyStats(runs);
    }
    return cachedStatsSnapshot ?? computeSegmentedMonthlyStats([]);
  }, [runs, cachedStatsSnapshot]);

  const stats = segmentedStats.all;
  const activeDashboardStats = segmentedStats[dashboardModality];

  const weeklyData = useMemo(() => {
    const weeks: { label: string; km: number; timeSec: number; avgPaceSec: number | null; startTimestamp: number }[] = [];
    const now = new Date();
    const currentMonday = getMonday(now);
    currentMonday.setHours(0, 0, 0, 0);

    for (let i = 7; i >= 0; i--) {
      const wStart = new Date(currentMonday);
      wStart.setDate(currentMonday.getDate() - (i * 7));
      const wEnd = new Date(wStart);
      wEnd.setDate(wStart.getDate() + 7);

      const label = `${wStart.getDate().toString().padStart(2, '0')}/${(wStart.getMonth() + 1).toString().padStart(2, '0')}`;

      let kmSum = 0;
      let timeSum = 0;
      runs.forEach(r => {
        const [y, m, d] = r.date.split('-').map(Number);
        const rDate = new Date(y, m - 1, d);
        if (rDate >= wStart && rDate < wEnd) {
          kmSum += r.distance;
          timeSum += r.timeSeconds;
        }
      });

      const avgPaceSec = kmSum > 0 && timeSum > 0 ? timeSum / kmSum : null;
      weeks.push({ label, km: kmSum, timeSec: timeSum, avgPaceSec, startTimestamp: wStart.getTime() });
    }
    return weeks;
  }, [runs]);

  const paceTrend = useMemo(() => {
    const active = weeklyData.filter(w => w.avgPaceSec !== null) as { label: string; avgPaceSec: number }[];
    if (active.length < 2) {
      return { activeCount: active.length, deltaSec: null as number | null };
    }
    const first = active[0].avgPaceSec;
    const last = active[active.length - 1].avgPaceSec;
    // Negative delta means faster pace (improvement!)
    return { activeCount: active.length, deltaSec: Math.round(last - first) };
  }, [weeklyData]);

  useEffect(() => {
    if (activeTab !== 'dashboard') return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const width = canvas.parentElement?.clientWidth || 350;
    const height = 180;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    ctx.scale(dpr, dpr);

    ctx.clearRect(0, 0, width, height);

    const maxKm = Math.max(...weeklyData.map(w => w.km), weeklyGoal > 0 ? weeklyGoal * 1.1 : 10, 10);
    const padding = 30;
    const chartHeight = height - padding - 25;
    const chartWidth = width - 20;
    const barWidth = Math.max(8, (chartWidth / weeklyData.length) - 10);

    weeklyData.forEach((w, index) => {
      const x = 15 + index * (chartWidth / weeklyData.length) + ((chartWidth / weeklyData.length - barWidth) / 2);
      const barH = (w.km / maxKm) * chartHeight;
      const y = height - 25 - barH;

      ctx.fillStyle = '#f1f5f9';
      ctx.beginPath();
      if (ctx.roundRect) {
        ctx.roundRect(x, height - 25 - chartHeight, barWidth, chartHeight, 6);
      } else {
        ctx.rect(x, height - 25 - chartHeight, barWidth, chartHeight);
      }
      ctx.fill();

      if (w.km > 0) {
        const hitGoal = weeklyGoal > 0 && w.km >= weeklyGoal;
        ctx.fillStyle = hitGoal ? '#10b981' : '#2563eb';
        ctx.beginPath();
        if (ctx.roundRect) {
          ctx.roundRect(x, y, barWidth, barH, [6, 6, 0, 0]);
        } else {
          ctx.rect(x, y, barWidth, barH);
        }
        ctx.fill();

        ctx.fillStyle = hitGoal ? '#047857' : '#334155';
        ctx.font = 'bold 10px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(w.km.toFixed(0) + 'k', x + barWidth / 2, Math.max(12, y - 4));
      }

      ctx.fillStyle = '#64748b';
      ctx.font = '10px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(w.label, x + barWidth / 2, height - 10);
    });

    // Weekly goal reference dashed line
    if (weeklyGoal > 0 && weeklyGoal <= maxKm) {
      const goalY = height - 25 - (weeklyGoal / maxKm) * chartHeight;
      ctx.save();
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(10, goalY);
      ctx.lineTo(width - 10, goalY);
      ctx.stroke();
      ctx.restore();

      ctx.fillStyle = '#b45309';
      ctx.font = 'bold 9px sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText(`Meta ${weeklyGoal}k`, width - 12, Math.max(10, goalY - 3));
    }

  }, [weeklyData, activeTab, weeklyGoal]);

  useEffect(() => {
    if (activeTab !== 'dashboard') return;
    const canvas = paceCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const width = canvas.parentElement?.clientWidth || 350;
    const height = 185;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    ctx.scale(dpr, dpr);

    ctx.clearRect(0, 0, width, height);

    const activePoints = weeklyData
      .map((w, idx) => ({ ...w, idx }))
      .filter((w): w is typeof w & { avgPaceSec: number } => w.avgPaceSec !== null);

    if (activePoints.length === 0) return;

    const padLeft = 40;
    const padRight = 18;
    const padTop = 26;
    const padBottom = 26;
    const plotW = width - padLeft - padRight;
    const plotH = height - padTop - padBottom;

    const paces = activePoints.map(p => p.avgPaceSec);
    const minP = Math.min(...paces);
    const maxP = Math.max(...paces);
    const spread = Math.max(20, maxP - minP);
    const yMinPace = Math.max(120, Math.floor((minP - spread * 0.25) / 5) * 5); // faster (top)
    const yMaxPace = Math.ceil((maxP + spread * 0.25) / 5) * 5; // slower (bottom)
    const range = Math.max(15, yMaxPace - yMinPace);

    const xFor = (idx: number) => padLeft + (idx / (weeklyData.length - 1)) * plotW;
    // Inverted Y: faster pace (smaller seconds) appears HIGHER on chart
    const yFor = (sec: number) => padTop + ((sec - yMinPace) / range) * plotH;

    // Horizontal dashed grid lines (3 ticks: fast, mid, slow)
    const ticks = [yMinPace, (yMinPace + yMaxPace) / 2, yMaxPace];
    ticks.forEach(tickSec => {
      const y = yFor(tickSec);
      ctx.save();
      ctx.strokeStyle = '#e2e8f0';
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(padLeft, y);
      ctx.lineTo(width - padRight, y);
      ctx.stroke();
      ctx.restore();

      ctx.fillStyle = '#94a3b8';
      ctx.font = '10px sans-serif';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText(formatPaceInput(tickSec), padLeft - 6, y);
    });

    // Subtle soft area fill under line (when >= 2 points)
    if (activePoints.length >= 2) {
      const grad = ctx.createLinearGradient(0, padTop, 0, padTop + plotH);
      grad.addColorStop(0, 'rgba(16, 185, 129, 0.22)');
      grad.addColorStop(1, 'rgba(16, 185, 129, 0.01)');

      ctx.beginPath();
      ctx.moveTo(xFor(activePoints[0].idx), padTop + plotH);
      activePoints.forEach(p => {
        ctx.lineTo(xFor(p.idx), yFor(p.avgPaceSec));
      });
      ctx.lineTo(xFor(activePoints[activePoints.length - 1].idx), padTop + plotH);
      ctx.closePath();
      ctx.fillStyle = grad;
      ctx.fill();

      // Line stroke
      ctx.beginPath();
      activePoints.forEach((p, i) => {
        const px = xFor(p.idx);
        const py = yFor(p.avgPaceSec);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.strokeStyle = '#059669';
      ctx.lineWidth = 2.5;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.stroke();
    }

    // Points & pace labels
    activePoints.forEach(p => {
      const px = xFor(p.idx);
      const py = yFor(p.avgPaceSec);

      ctx.beginPath();
      ctx.arc(px, py, 4.5, 0, Math.PI * 2);
      ctx.fillStyle = '#059669';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();

      ctx.fillStyle = '#065f46';
      ctx.font = 'bold 9.5px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillText(formatPaceInput(p.avgPaceSec), px, Math.max(11, py - 7));
    });

    // Week X labels
    weeklyData.forEach((w, idx) => {
      ctx.fillStyle = w.avgPaceSec !== null ? '#475569' : '#cbd5e1';
      ctx.font = '10px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(w.label, xFor(idx), height - 16);
    });
  }, [weeklyData, activeTab]);

  const sortedRuns = useMemo(() => {
    return [...runs].sort((a, b) => b.date.localeCompare(a.date));
  }, [runs]);

  const filterCounts = useMemo(() => {
    return {
      Todos: sortedRuns.length,
      Longão: sortedRuns.filter(r => r.type === 'Longão').length,
      Intervalado: sortedRuns.filter(r => r.type === 'Intervalado').length,
      Prova: sortedRuns.filter(r => r.type === 'Prova').length,
    };
  }, [sortedRuns]);

  const activeAdvancedFilterCount = useMemo(() => {
    let count = 0;
    if (filterShoeId !== 'all') count++;
    if (filterStartDate) count++;
    if (filterEndDate) count++;
    if (sortOption !== 'recent') count++;
    return count;
  }, [filterShoeId, filterStartDate, filterEndDate, sortOption]);

  const hasActiveFilters =
    historyFilter !== 'Todos' ||
    searchQuery.trim() !== '' ||
    filterShoeId !== 'all' ||
    Boolean(filterStartDate) ||
    Boolean(filterEndDate) ||
    sortOption !== 'recent';

  const clearAllFilters = () => {
    setHistoryFilter('Todos');
    setSearchQuery('');
    setFilterShoeId('all');
    setFilterStartDate('');
    setFilterEndDate('');
    setSortOption('recent');
  };

  const filteredRuns = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = sortedRuns.filter(r => {
      if (dashboardModality === 'trail' && !isRunTrailModality(r)) return false;
      if (dashboardModality === 'run' && isRunTrailModality(r)) return false;
      if (historyFilter !== 'Todos' && r.type !== historyFilter) return false;
      if (filterShoeId !== 'all' && r.shoeId !== filterShoeId) return false;
      if (filterStartDate && r.date < filterStartDate) return false;
      if (filterEndDate && r.date > filterEndDate) return false;
      if (q) {
        const [y, m, d] = r.date.split('-');
        const brDate = `${d}/${m}/${y}`;
        const shoe = r.shoeId ? shoesById.get(r.shoeId) : undefined;
        const haystack = [
          r.notes || '',
          r.type,
          brDate,
          r.weather || '',
          shoe?.name || '',
          shoe?.brand || '',
          shoe?.nickname || '',
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });

    if (sortOption === 'distance_desc') {
      return [...list].sort((a, b) => b.distance - a.distance);
    }
    if (sortOption === 'pace_asc') {
      return [...list].sort((a, b) => a.paceSeconds - b.paceSeconds);
    }
    if (sortOption === 'elevation_desc') {
      return [...list].sort((a, b) => (b.elevationGain || 0) - (a.elevationGain || 0));
    }
    return list;
  }, [sortedRuns, dashboardModality, historyFilter, filterShoeId, filterStartDate, filterEndDate, searchQuery, sortOption, shoesById]);

  const activePlanRuns = useMemo(() => {
    if (planRunSelectionMode === 'all') return sortedRuns;
    const selectedSet = new Set(selectedPlanRunIds);
    return sortedRuns.filter(r => selectedSet.has(r.id));
  }, [sortedRuns, planRunSelectionMode, selectedPlanRunIds]);

  const selectedPlanKm = useMemo(() => {
    const selectedSet = new Set(selectedPlanRunIds);
    return sortedRuns.reduce((sum, r) => (selectedSet.has(r.id) ? sum + r.distance : sum), 0);
  }, [sortedRuns, selectedPlanRunIds]);

  const validSelectedCount = useMemo(() => {
    const selectedSet = new Set(selectedPlanRunIds);
    return sortedRuns.filter(r => selectedSet.has(r.id)).length;
  }, [sortedRuns, selectedPlanRunIds]);

  const syncPreview = useMemo(() => {
    const ageNum = Math.min(100, Math.max(12, Number(userProfile.age) || 30));
    const heightCm = Math.min(250, Math.max(100, Number(userProfile.height) || 170));
    const weightNum = Math.min(250, Math.max(30, Number(userProfile.weight) || 70));
    const heightM = heightCm / 100;
    const bmi = Math.round((weightNum / (heightM * heightM)) * 10) / 10;
    const tanakaMaxHr = Math.round(208 - 0.7 * ageNum);
    let observedMax = 0;
    let hardMax = 0;
    let hrCount = 0;
    let totalKm = 0;
    let totalElevation = 0;
    let lapsCount = 0;
    let weightedDistSum = 0;
    let weightedTimeSum = 0;
    let oldestMs: number | null = null;
    let newestMs: number | null = null;
    let dist28 = 0;
    let oldestIn28Ms: number | null = null;

    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const todayMs = today.getTime();
    const cutoff28 = new Date(today);
    cutoff28.setDate(today.getDate() - 28);

    activePlanRuns.forEach(r => {
      totalKm += r.distance;
      if (r.elevationGain && r.elevationGain > 0) totalElevation += r.elevationGain;
      if (r.laps && r.laps.length > 0) lapsCount++;
      if (r.avgHr !== undefined || r.maxHr !== undefined) hrCount++;
      if (r.maxHr !== undefined && r.maxHr > observedMax) observedMax = r.maxHr;
      if ((r.type === 'Prova' || r.type === 'Intervalado') && r.maxHr !== undefined && r.maxHr > hardMax) {
        hardMax = r.maxHr;
      }

      const [y, m, d] = r.date.split('-').map(Number);
      const rDate = new Date(y, m - 1, d);
      const ms = rDate.getTime();
      if (oldestMs === null || ms < oldestMs) oldestMs = ms;
      if (newestMs === null || ms > newestMs) newestMs = ms;
      const daysAgo = Math.max(0, (todayMs - ms) / 86400000);
      const weight = daysAgo <= 30 ? 1.0 : daysAgo <= 90 ? 0.75 : 0.5;
      weightedDistSum += r.distance * weight;
      weightedTimeSum += r.timeSeconds * weight;

      if (rDate >= cutoff28) {
        dist28 += r.distance;
        if (oldestIn28Ms === null || ms < oldestIn28Ms) oldestIn28Ms = ms;
      }
    });

    const maxHr = observedMax > tanakaMaxHr ? observedMax : hardMax >= tanakaMaxHr - 20 && hardMax > 0 ? hardMax : tanakaMaxHr;
    const hrIsObserved = observedMax > tanakaMaxHr || (hardMax >= tanakaMaxHr - 20 && hardMax > 0);
    const recentAvgPace = weightedDistSum > 0 ? weightedTimeSum / weightedDistSum : 0;

    let weeklyVol = 0;
    if (dist28 > 0 && oldestIn28Ms !== null) {
      const spanDays = Math.max(1, (todayMs - oldestIn28Ms) / 86400000);
      const weeksCovered = Math.min(4, Math.max(1, Math.ceil(spanDays / 7)));
      weeklyVol = Math.round((dist28 / weeksCovered) * 10) / 10;
    } else if (oldestMs !== null && newestMs !== null && totalKm > 0) {
      const spanDays = Math.max(7, (newestMs - oldestMs) / 86400000 + 1);
      weeklyVol = Math.round((totalKm / Math.max(1, spanDays / 7)) * 10) / 10;
    }

    const goalPreview = parseGoalPreview(userProfile.goal);

    return {
      bmi,
      bmiCategory: getBmiCategory(bmi),
      maxHr,
      hrIsObserved,
      hrCount,
      weeklyVol28: weeklyVol,
      recentAvgPace,
      runsCount: activePlanRuns.length,
      totalAvailableRuns: sortedRuns.length,
      totalKm: Math.round(totalKm * 10) / 10,
      totalElevation: Math.round(totalElevation),
      lapsCount,
      isCustomSelection: planRunSelectionMode === 'selected',
      goalPreview,
    };
  }, [userProfile.age, userProfile.height, userProfile.weight, userProfile.goal, activePlanRuns, sortedRuns.length, planRunSelectionMode]);

  const goalProgress = monthlyGoal > 0 ? Math.min(100, (stats.monthKm / monthlyGoal) * 100) : 0;
  const weeklyGoalProgress = weeklyGoal > 0 ? Math.min(100, (stats.weekKm / weeklyGoal) * 100) : 0;

  return (
    <div className="min-h-screen bg-[#f8fafc] dark:bg-slate-950 text-slate-900 dark:text-slate-100 pb-28 font-sans selection:bg-blue-600 selection:text-white transition-colors duration-200">
      {/* Header */}
      <header className="sticky top-0 z-30 bg-white/85 dark:bg-slate-900/90 backdrop-blur-md border-b border-slate-200/80 dark:border-slate-800 shadow-xs transition-colors duration-200">
        <div className="max-w-md mx-auto px-4 py-3 flex items-center justify-between gap-2">
          <div className="flex items-center space-x-2.5 min-w-0">
            <img
              src="/icons/app-logo-192.png"
              alt={t('app.logoAlt')}
              width={40}
              height={40}
              loading="eager"
              decoding="sync"
              className="w-10 h-10 rounded-2xl object-cover shadow-md shadow-slate-900/15 ring-1 ring-slate-200/80 shrink-0"
            />
            <div className="min-w-0">
              <h1 className="text-base font-extrabold tracking-tight text-slate-900 truncate">{t('app.title')}</h1>
              <p className="text-[11px] font-medium text-slate-500 truncate">{t('app.subtitle')}</p>
            </div>
          </div>
          <div className="flex items-center space-x-0.5 shrink-0">
            <div ref={langMenuRef} className="relative">
              <button
                type="button"
                onClick={() => setIsLangMenuOpen(prev => !prev)}
                className={`p-2 rounded-xl transition-colors flex items-center justify-center cursor-pointer ${
                  isLangMenuOpen
                    ? 'bg-blue-50 text-blue-600 ring-1 ring-blue-200'
                    : 'hover:bg-blue-50 text-slate-600'
                }`}
                title={t('language.label')}
                aria-label={t('language.label')}
                aria-expanded={isLangMenuOpen}
                aria-haspopup="menu"
              >
                <LanguageFlag code={currentLang} className="w-5 h-3.5" />
              </button>
              {isLangMenuOpen && (
                <div
                  role="menu"
                  aria-label={t('language.label')}
                  className="absolute right-0 mt-1.5 w-40 bg-white rounded-2xl border border-slate-200/90 shadow-xl shadow-slate-900/10 p-1.5 z-40 animate-in fade-in zoom-in-95 duration-100"
                >
                  {LANGUAGE_OPTIONS.map(opt => {
                    const isActive = currentLang === opt.code;
                    return (
                      <button
                        key={opt.code}
                        type="button"
                        role="menuitemradio"
                        aria-checked={isActive}
                        onClick={() => {
                          handleLanguageChange(opt.code);
                          setIsLangMenuOpen(false);
                        }}
                        className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                          isActive
                            ? 'bg-blue-50 text-blue-700'
                            : 'text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <span className="flex items-center gap-2 min-w-0">
                          <LanguageFlag code={opt.code} className="w-5 h-3.5" />
                          <span className="truncate">{opt.label}</span>
                        </span>
                        {isActive && <Check className="w-3.5 h-3.5 text-blue-600 shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={() => setIsNotificationsModalOpen(true)}
              className="relative p-2 text-slate-500 hover:text-blue-600 hover:bg-blue-50 rounded-xl transition-colors"
              title="Notificações e alertas"
              aria-label="Abrir configurações de notificações"
            >
              <Bell className="w-5 h-5" />
              {notifPrefs.enabled && getNotificationPermission() === 'granted' && (
                <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-emerald-500 ring-2 ring-white" />
              )}
            </button>
            <button
              onClick={() => setIsTutorialOpen(true)}
              className="p-2 text-slate-500 dark:text-slate-400 hover:text-blue-600 dark:hover:text-blue-400 hover:bg-blue-50 dark:hover:bg-slate-800 rounded-xl transition-colors"
              title={t('nav.guide')}
            >
              <BookOpen className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={toggleQuickTheme}
              className="p-2 text-slate-500 dark:text-amber-400 hover:text-blue-600 dark:hover:text-amber-300 hover:bg-blue-50 dark:hover:bg-slate-800 rounded-xl transition-colors cursor-pointer"
              title={resolvedTheme === 'dark' ? 'Alternar para Modo Claro' : 'Alternar para Modo Escuro'}
              aria-label={resolvedTheme === 'dark' ? 'Alternar para Modo Claro' : 'Alternar para Modo Escuro'}
            >
              {resolvedTheme === 'dark' ? (
                <Sun className="w-5 h-5" />
              ) : (
                <Moon className="w-5 h-5" />
              )}
            </button>
            <button
              type="button"
              onClick={() => setIsProfileModalOpen(true)}
              className="relative rounded-full p-0.5 ml-0.5 hover:ring-2 hover:ring-blue-500/40 transition-all cursor-pointer shrink-0 active:scale-95"
              title="Perfil e foto do atleta"
              aria-label="Abrir perfil e foto do atleta"
            >
              {athleteAvatarUrl ? (
                <img
                  src={athleteAvatarUrl}
                  alt={athleteMeta.name || 'Perfil'}
                  className="w-9 h-9 rounded-full object-cover border-2 border-slate-200/90 shadow-sm"
                />
              ) : getAthleteInitials(athleteMeta.name) ? (
                <span className="w-9 h-9 rounded-full bg-gradient-to-br from-blue-600 to-indigo-600 text-white text-xs font-extrabold flex items-center justify-center shadow-sm">
                  {getAthleteInitials(athleteMeta.name)}
                </span>
              ) : (
                <span className="w-9 h-9 rounded-full bg-slate-100 text-slate-600 border border-slate-200 flex items-center justify-center shadow-xs">
                  <User className="w-4 h-4" />
                </span>
              )}
              {!athleteAvatarUrl && (
                <span
                  className="absolute -bottom-0.5 -right-0.5 w-4 h-4 rounded-full bg-blue-600 text-white border-2 border-white flex items-center justify-center shadow-xs"
                  aria-hidden="true"
                >
                  <Camera className="w-2.5 h-2.5 stroke-[2.5]" />
                </span>
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Navigation Tabs */}
      <div className="max-w-md mx-auto px-4 pt-4">
        <div className="grid grid-cols-4 gap-1 bg-slate-200/70 p-1 rounded-2xl border border-slate-200">
          <button
            type="button"
            onClick={() => setActiveTab('dashboard')}
            className={`py-2.5 px-1 rounded-xl text-[11px] sm:text-xs font-bold flex items-center justify-center gap-1 transition-all min-w-0 cursor-pointer ${
              activeTab === 'dashboard'
                ? 'bg-white text-blue-600 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Activity className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
            <span className="truncate">{currentLang === 'pt-BR' ? 'Diário' : t('nav.diary')}</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('feed')}
            className={`py-2.5 px-1 rounded-xl text-[11px] sm:text-xs font-bold flex items-center justify-center gap-1 transition-all min-w-0 cursor-pointer ${
              activeTab === 'feed'
                ? 'bg-white text-blue-600 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Newspaper className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
            <span className="truncate">Feed</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('trail')}
            title={t('nav.trail')}
            aria-label={t('nav.trail')}
            className={`py-2.5 px-1 rounded-xl text-[11px] sm:text-xs font-bold flex items-center justify-center gap-1 transition-all min-w-0 cursor-pointer ${
              activeTab === 'trail'
                ? 'bg-amber-50 text-amber-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Mountain className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-amber-600 shrink-0" />
            <span className="truncate">Trail</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('coach')}
            title={t('nav.coach')}
            aria-label={t('nav.coach')}
            className={`py-2.5 px-1 rounded-xl text-[11px] sm:text-xs font-bold flex items-center justify-center gap-1 transition-all min-w-0 cursor-pointer ${
              activeTab === 'coach'
                ? 'bg-blue-50 text-blue-700 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <RoadIcon className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-blue-600 shrink-0" />
            <span className="truncate">Run</span>
            {planSync && planSync.overdueCount > 0 && (
              <span
                className="bg-amber-500 text-white text-[9px] font-black px-1.5 py-0.5 rounded-full leading-none shrink-0"
                title={t('nav.overdueTooltip', { count: planSync.overdueCount })}
              >
                {planSync.overdueCount}
              </span>
            )}
          </button>
        </div>
      </div>

      <main className="max-w-md mx-auto px-4 pt-3.5 space-y-5">
        {/* Top-of-app mandatory profile completion notice */}
        <ProfileCompletionNotice
          isProfileComplete={isAthleteProfileComplete(athleteMeta)}
          isCloudAuthenticated={isCloudSessionActive}
          cloudAuthChecked={cloudSessionChecked}
          onOpenProfileModal={() => setIsProfileModalOpen(true)}
        />

        {/* Non-intrusive rotating sponsor banner (skipped on Feed where sponsors appear natively) + primary horizontal action (Diário only) */}
        {activeTab !== 'feed' && (
          <div className="space-y-3">
            <SponsorBanner placement={activeTab === 'coach' ? 'treinador_ia' : 'meu_diario'} />
            {activeTab === 'dashboard' && (
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => openAddModal()}
                  className="w-full flex items-center justify-center gap-2 bg-blue-600 hover:bg-blue-700 active:bg-blue-800 text-white font-bold px-3 py-3 rounded-2xl text-xs sm:text-sm tracking-tight transition-all shadow-md shadow-blue-600/20 active:scale-[0.99] cursor-pointer"
                >
                  <span className="w-5 h-5 rounded-full bg-white/20 flex items-center justify-center shrink-0">
                    <Plus className="w-3.5 h-3.5 stroke-[2.75]" />
                  </span>
                  <span className="truncate">{t('nav.newRun')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setIsLiveTrackerOpen(true)}
                  className="w-full flex items-center justify-center gap-2 bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-600 hover:to-orange-600 active:from-amber-700 active:to-orange-700 text-slate-950 font-bold px-3 py-3 rounded-2xl text-xs sm:text-sm tracking-tight transition-all shadow-md shadow-amber-500/20 active:scale-[0.99] cursor-pointer"
                >
                  <span className="w-5 h-5 rounded-full bg-slate-950/15 flex items-center justify-center shrink-0">
                    <Navigation className="w-3.5 h-3.5 stroke-[2.5]" />
                  </span>
                  <span className="truncate">Corrida GPS</span>
                </button>
              </div>
            )}
          </div>
        )}

        {activeTab === 'dashboard' ? (
          <>
            {/* Training Plan Alert Banner (Overdue or Today) */}
            {planSync && !dismissedPlanAlert && (planSync.overdueCount > 0 || planSync.todayItem) && (
              <section
                className={`rounded-3xl p-4 border shadow-sm space-y-2.5 animate-in fade-in ${
                  planSync.overdueCount > 0
                    ? 'bg-amber-50/90 border-amber-200'
                    : 'bg-blue-50/90 border-blue-200'
                }`}
              >
                {(() => {
                  const isOverdue = planSync.overdueCount > 0;
                  const focusItem = isOverdue ? planSync.overdueItems[0] : planSync.todayItem!;
                  return (
                    <>
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-start space-x-2.5 min-w-0">
                          <div
                            className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                              isOverdue
                                ? 'bg-amber-100 text-amber-700'
                                : 'bg-blue-100 text-blue-700'
                            }`}
                          >
                            {isOverdue ? (
                              <AlertTriangle className="w-4 h-4" />
                            ) : (
                              <Calendar className="w-4 h-4" />
                            )}
                          </div>
                          <div className="min-w-0">
                            <h3
                              className={`text-xs font-extrabold ${
                                isOverdue ? 'text-amber-900' : 'text-blue-900'
                              }`}
                            >
                              {isOverdue
                                ? t('alerts.overdueTitle', { count: planSync.overdueCount })
                                : t('alerts.todayTitle')}
                            </h3>
                            <p
                              className={`text-[11px] leading-snug mt-0.5 ${
                                isOverdue ? 'text-amber-800/90' : 'text-blue-800/90'
                              }`}
                            >
                              <strong>{focusItem.workout.day}</strong>
                              {focusItem.scheduledDateBr ? ` (${focusItem.scheduledDateBr})` : ''} ·{' '}
                              {focusItem.workout.type} {formatDistance(focusItem.workout.distance)}
                              {isOverdue ? ' — você pode registrar, concluir ou pular.' : ''}
                            </p>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => setDismissedPlanAlert(true)}
                          className={`p-1 rounded-lg transition-colors shrink-0 ${
                            isOverdue
                              ? 'text-amber-600/70 hover:text-amber-900 hover:bg-amber-100'
                              : 'text-blue-600/70 hover:text-blue-900 hover:bg-blue-100'
                          }`}
                          title="Ocultar aviso nesta sessão"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            openAddModal({
                              distance: focusItem.workout.distance,
                              type: focusItem.workout.type,
                              targetPace: focusItem.workout.targetPace,
                              notes: `${focusItem.workout.day}: ${focusItem.workout.description}`,
                              planWorkoutId: focusItem.workoutId,
                              scheduledDate: focusItem.scheduledDate || undefined,
                            })
                          }
                          className={`px-3 py-1.5 rounded-xl text-[11px] font-bold text-white shadow-xs transition-all inline-flex items-center space-x-1 ${
                            isOverdue
                              ? 'bg-amber-600 hover:bg-amber-700'
                              : 'bg-blue-600 hover:bg-blue-700'
                          }`}
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>{t('alerts.logNow')}</span>
                        </button>
                        {isOverdue && (
                          <button
                            type="button"
                            onClick={() => handleToggleWorkoutSkip(focusItem)}
                            className="px-2.5 py-1.5 rounded-xl text-[11px] font-bold bg-white/80 hover:bg-white text-amber-800 border border-amber-200 transition-all inline-flex items-center space-x-1"
                          >
                            <SkipForward className="w-3.5 h-3.5" />
                            <span>{t('alerts.skipOptional')}</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setActiveTab('coach')}
                          className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold transition-all ${
                            isOverdue
                              ? 'text-amber-800 hover:underline'
                              : 'text-blue-700 hover:underline'
                          }`}
                        >
                          {t('alerts.viewPlan')}
                        </button>
                      </div>
                    </>
                  );
                })()}
              </section>
            )}

            {/* Weekly & Monthly Goals Card */}
            <section className="bg-white rounded-3xl p-5 border border-slate-200/80 shadow-sm space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center space-x-2">
                  <div className="w-7 h-7 rounded-lg bg-amber-50 text-amber-600 flex items-center justify-center">
                    <Target className="w-4 h-4" />
                  </div>
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-500">{t('goals.title')}</span>
                </div>
                <button
                  onClick={() => {
                    setTempGoal(monthlyGoal.toString());
                    setTempWeeklyGoal(weeklyGoal.toString());
                    setIsGoalModalOpen(true);
                  }}
                  className="text-xs font-semibold text-blue-600 hover:underline flex items-center space-x-1"
                >
                  <Settings className="w-3.5 h-3.5" />
                  <span>{t('goals.adjust')}</span>
                </button>
              </div>

              {/* Meta Semanal */}
              <div className="space-y-1.5">
                <div className="flex items-baseline justify-between">
                  <div>
                    <span className="text-[11px] font-bold text-slate-500 block">{t('goals.weeklyLabel')}</span>
                    <div className="text-lg font-black text-slate-900">
                      {formatDistance(stats.weekKm)} <span className="text-xs font-semibold text-slate-400">/ {weeklyGoal} km</span>
                    </div>
                  </div>
                  {weeklyGoalProgress >= 100 ? (
                    <button
                      type="button"
                      onClick={() =>
                        setCelebration({
                          kind: 'weekly',
                          weekKm: stats.weekKm,
                          weeklyGoal,
                          monthKm: stats.monthKm,
                          monthlyGoal,
                        })
                      }
                      className="text-xs font-extrabold px-2.5 py-1 rounded-full text-emerald-700 bg-emerald-50 border border-emerald-200 inline-flex items-center space-x-1 hover:bg-emerald-100 transition-colors"
                      title="Ver comemoração"
                    >
                      <Trophy className="w-3 h-3" />
                      <span>{Math.round((stats.weekKm / weeklyGoal) * 100)}%</span>
                    </button>
                  ) : (
                    <div className="text-xs font-extrabold px-2.5 py-1 rounded-full text-orange-600 bg-orange-50">
                      {weeklyGoalProgress.toFixed(0)}%
                    </div>
                  )}
                </div>
                <div className="w-full bg-slate-100 h-2.5 rounded-full overflow-hidden p-0.5">
                  <div
                    className={`h-full rounded-full transition-all duration-500 ${weeklyGoalProgress >= 100 ? 'bg-gradient-to-r from-emerald-500 to-teal-500' : 'bg-gradient-to-r from-orange-400 to-amber-500'}`}
                    style={{ width: `${weeklyGoalProgress}%` }}
                  ></div>
                </div>
              </div>

              <div className="border-t border-slate-100"></div>

              {/* Meta Mensal */}
              <div className="space-y-1.5">
                <div className="flex items-baseline justify-between">
                  <div>
                    <span className="text-[11px] font-bold text-slate-500 block">{t('goals.monthlyLabel')}</span>
                    <div className="text-lg font-black text-slate-900">
                      {formatDistance(stats.monthKm)} <span className="text-xs font-semibold text-slate-400">/ {monthlyGoal} km</span>
                    </div>
                  </div>
                  {goalProgress >= 100 ? (
                    <button
                      type="button"
                      onClick={() =>
                        setCelebration({
                          kind: 'monthly',
                          weekKm: stats.weekKm,
                          weeklyGoal,
                          monthKm: stats.monthKm,
                          monthlyGoal,
                        })
                      }
                      className="text-xs font-extrabold px-2.5 py-1 rounded-full text-emerald-700 bg-emerald-50 border border-emerald-200 inline-flex items-center space-x-1 hover:bg-emerald-100 transition-colors"
                      title={t('goals.viewCelebration')}
                    >
                      <Trophy className="w-3 h-3" />
                      <span>{Math.round((stats.monthKm / monthlyGoal) * 100)}%</span>
                    </button>
                  ) : (
                    <div className="text-xs font-extrabold px-2.5 py-1 rounded-full text-blue-600 bg-blue-50">
                      {goalProgress.toFixed(0)}%
                    </div>
                  )}
                </div>
                <div className="w-full bg-slate-100 h-2.5 rounded-full overflow-hidden p-0.5">
                  <div
                    className={`h-full rounded-full transition-all duration-500 ${goalProgress >= 100 ? 'bg-gradient-to-r from-emerald-500 to-teal-500' : 'bg-gradient-to-r from-blue-500 to-indigo-600'}`}
                    style={{ width: `${goalProgress}%` }}
                  ></div>
                </div>
              </div>
            </section>

            {/* Segmented Dashboard Modality Switcher (Todos / Run / Trail) */}
            <section
              aria-label="Filtro de modalidade do painel"
              className="bg-white dark:bg-slate-900 rounded-2xl p-1.5 border border-slate-200/80 dark:border-slate-800 shadow-xs grid grid-cols-3 gap-1"
            >
              <button
                type="button"
                onClick={() => setDashboardModality('all')}
                aria-pressed={dashboardModality === 'all'}
                className={`py-2 px-2 rounded-xl text-xs font-extrabold transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                  dashboardModality === 'all'
                    ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-950 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                <Activity className="w-3.5 h-3.5 shrink-0" />
                <span>Todos</span>
                <span className="text-[10px] opacity-75">({segmentedStats.all.totalRuns})</span>
              </button>
              <button
                type="button"
                onClick={() => setDashboardModality('run')}
                aria-pressed={dashboardModality === 'run'}
                className={`py-2 px-2 rounded-xl text-xs font-extrabold transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                  dashboardModality === 'run'
                    ? 'bg-orange-500 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-orange-600 dark:hover:text-orange-400'
                }`}
              >
                <RoadIcon className="w-3.5 h-3.5 shrink-0" />
                <span>Run</span>
                <span className="text-[10px] opacity-80">({segmentedStats.run.totalRuns})</span>
              </button>
              <button
                type="button"
                onClick={() => setDashboardModality('trail')}
                aria-pressed={dashboardModality === 'trail'}
                className={`py-2 px-2 rounded-xl text-xs font-extrabold transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                  dashboardModality === 'trail'
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-emerald-600 dark:hover:text-emerald-400'
                }`}
              >
                <Mountain className="w-3.5 h-3.5 shrink-0" />
                <span>Trail</span>
                <span className="text-[10px] opacity-80">({segmentedStats.trail.totalRuns})</span>
              </button>
            </section>

            {/* Dashboard Grid Cards */}
            <section className="grid grid-cols-2 gap-3">
              <div className="bg-white dark:bg-slate-900 rounded-3xl p-4 border border-slate-200/80 dark:border-slate-800 shadow-sm">
                <div className="flex items-center space-x-1.5 text-slate-500 dark:text-slate-400 mb-1">
                  <Flame className={`w-4 h-4 ${dashboardModality === 'trail' ? 'text-emerald-500' : 'text-orange-500'}`} />
                  <span className="text-xs font-semibold">{t('stats.thisWeek')}</span>
                </div>
                <div className="text-xl font-extrabold text-slate-900 dark:text-slate-100">
                  {formatDistance(activeDashboardStats.weekKm)}
                </div>
                <p className="text-[10px] font-medium text-slate-400 mt-0.5">
                  {dashboardModality === 'run'
                    ? 'Asfalto (Run)'
                    : dashboardModality === 'trail'
                      ? 'Montanha (Trail)'
                      : t('stats.weekRange')}
                </p>
              </div>

              <div className="bg-white dark:bg-slate-900 rounded-3xl p-4 border border-slate-200/80 dark:border-slate-800 shadow-sm">
                <div className="flex items-center space-x-1.5 text-slate-500 dark:text-slate-400 mb-1">
                  <Clock className={`w-4 h-4 ${dashboardModality === 'trail' ? 'text-emerald-500' : 'text-blue-500'}`} />
                  <span className="text-xs font-semibold">{t('stats.avgPace')}</span>
                </div>
                <div className="text-xl font-extrabold text-slate-900 dark:text-slate-100">
                  {formatPace(activeDashboardStats.avgPace)}
                </div>
                <p className="text-[10px] font-medium text-slate-400 mt-0.5">{t('stats.overallAvg')}</p>
              </div>

              <div className="bg-white dark:bg-slate-900 rounded-3xl p-4 border border-slate-200/80 dark:border-slate-800 shadow-sm">
                <div className="flex items-center space-x-1.5 text-slate-500 dark:text-slate-400 mb-1">
                  <Trophy className="w-4 h-4 text-amber-500" />
                  <span className="text-xs font-semibold">{t('stats.bestPace')}</span>
                </div>
                <div className="text-xl font-extrabold text-slate-900 dark:text-slate-100">
                  {formatPace(activeDashboardStats.bestPace)}
                </div>
                <p className="text-[10px] font-medium text-slate-400 mt-0.5">{t('stats.personalRecord')}</p>
              </div>

              <div className="bg-white dark:bg-slate-900 rounded-3xl p-4 border border-slate-200/80 dark:border-slate-800 shadow-sm">
                <div className="flex items-center space-x-1.5 text-slate-500 dark:text-slate-400 mb-1">
                  <TrendingUp className={`w-4 h-4 ${dashboardModality === 'run' ? 'text-orange-500' : 'text-emerald-500'}`} />
                  <span className="text-xs font-semibold">{t('stats.totalOverall')}</span>
                </div>
                <div className="text-xl font-extrabold text-slate-900 dark:text-slate-100">
                  {formatDistance(activeDashboardStats.totalKm)}
                </div>
                <p className="text-[10px] font-medium text-slate-400 mt-0.5">{t('stats.runsCount', { count: activeDashboardStats.totalRuns })}</p>
              </div>

              <div className={`col-span-2 bg-white dark:bg-slate-900 rounded-3xl p-4 border shadow-sm flex items-center justify-between gap-3 ${
                dashboardModality === 'trail'
                  ? 'border-emerald-300/80 dark:border-emerald-700/70'
                  : 'border-slate-200/80 dark:border-slate-800'
              }`}>
                <div className="flex items-center space-x-3">
                  <div className={`w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 ${
                    dashboardModality === 'trail'
                      ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400'
                      : 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400'
                  }`}>
                    <Mountain className="w-5 h-5" />
                  </div>
                  <div>
                    <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 block">
                      {dashboardModality === 'trail' ? 'Altimetria Acumulada Trail (D+)' : t('stats.elevation')}
                    </span>
                    <div className="text-xl font-extrabold text-slate-900 dark:text-slate-100 leading-tight">
                      +{activeDashboardStats.totalElevation.toLocaleString(currentLang)} m
                    </div>
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <span className={`text-[10px] font-bold px-2.5 py-1 rounded-full border ${
                    dashboardModality === 'trail'
                      ? 'text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-800'
                      : 'text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/60 border-indigo-100 dark:border-indigo-800'
                  }`}>
                    {t('stats.monthPrefix')}: +{activeDashboardStats.monthElevation.toLocaleString(currentLang)} m
                  </span>
                </div>
              </div>
            </section>

            {/* Weekly Chart Section */}
            <section className="bg-white rounded-3xl p-5 border border-slate-200/80 shadow-sm">
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center space-x-2">
                  <div className="w-7 h-7 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center">
                    <BarChart3 className="w-4 h-4" />
                  </div>
                  <h2 className="text-sm font-bold text-slate-900">{t('stats.weeklyChartTitle')}</h2>
                </div>
              </div>
              <div className="w-full">
                <canvas ref={canvasRef} className="w-full h-[180px] block" />
              </div>
            </section>

            {/* Weekly Pace Evolution Chart */}
            <section className="bg-white rounded-3xl p-5 border border-slate-200/80 shadow-sm">
              <div className="flex items-center justify-between gap-2 mb-3">
                <div className="flex items-center space-x-2">
                  <div className="w-7 h-7 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center">
                    <TrendingUp className="w-4 h-4" />
                  </div>
                  <div>
                    <h2 className="text-sm font-bold text-slate-900">{t('stats.paceChartTitle')}</h2>
                    <p className="text-[10px] text-slate-400">{t('stats.paceChartHint')}</p>
                  </div>
                </div>
                {paceTrend.deltaSec !== null && (
                  <span
                    className={`text-[10px] font-extrabold px-2.5 py-1 rounded-full border shrink-0 ${
                      paceTrend.deltaSec < 0
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : paceTrend.deltaSec > 0
                          ? 'bg-amber-50 text-amber-700 border-amber-200'
                          : 'bg-slate-50 text-slate-600 border-slate-200'
                    }`}
                  >
                    {paceTrend.deltaSec < 0
                      ? `${Math.abs(paceTrend.deltaSec)}${t('stats.fasterSuffix')}`
                      : paceTrend.deltaSec > 0
                        ? `+${paceTrend.deltaSec}s/km`
                        : t('stats.stable')}
                  </span>
                )}
              </div>
              {paceTrend.activeCount === 0 ? (
                <div className="h-[140px] flex items-center justify-center text-center bg-slate-50 rounded-2xl border border-slate-100 px-4">
                  <p className="text-xs text-slate-400">
                    {t('stats.paceEmpty')}
                  </p>
                </div>
              ) : (
                <div className="w-full">
                  <canvas ref={paceCanvasRef} className="w-full h-[185px] block" />
                </div>
              )}
            </section>

            {/* Quick Tools Bar (Race Predictor, Gear Tracker, Badges) */}
            <section className="grid grid-cols-3 gap-2.5">
              <button
                type="button"
                onClick={() => setIsRacePredictorOpen(true)}
                className="bg-white hover:bg-slate-50 p-3 rounded-2xl border border-slate-200/80 shadow-xs text-left transition-all flex flex-col justify-between space-y-1"
              >
                <div className="w-7 h-7 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center">
                  <Trophy className="w-4 h-4" />
                </div>
                <div>
                  <div className="text-xs font-extrabold text-slate-900 leading-tight">{t('tools.predictorTitle')}</div>
                  <div className="text-[10px] text-slate-400">{t('tools.predictorSub')}</div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setIsShoeModalOpen(true)}
                className="bg-white hover:bg-slate-50 p-3 rounded-2xl border border-slate-200/80 shadow-xs text-left transition-all flex flex-col justify-between space-y-1"
              >
                <div className="w-7 h-7 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
                  <Footprints className="w-4 h-4" />
                </div>
                <div>
                  <div className="text-xs font-extrabold text-slate-900 leading-tight">{t('tools.shoesTitle')}</div>
                  <div className="text-[10px] text-slate-400">
                    {t('tools.shoesSub', { count: shoes.length })}
                  </div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setIsBadgesModalOpen(true)}
                className="bg-white hover:bg-slate-50 p-3 rounded-2xl border border-slate-200/80 shadow-xs text-left transition-all flex flex-col justify-between space-y-1"
              >
                <div className="w-7 h-7 rounded-xl bg-purple-50 text-purple-600 flex items-center justify-center">
                  <Award className="w-4 h-4" />
                </div>
                <div>
                  <div className="text-xs font-extrabold text-slate-900 leading-tight">{t('tools.badgesTitle')}</div>
                  <div className="text-[10px] text-slate-400">{t('tools.badgesSub', { unlocked: unlockedBadgeCount, total: BADGE_DEFINITIONS.length })}</div>
                </div>
              </button>
            </section>

            {/* Acute / Chronic Load Ratio Card */}
            <section className="bg-white rounded-3xl p-4 border border-slate-200/80 shadow-sm flex items-center justify-between gap-3">
              <div className="flex items-center space-x-3 min-w-0">
                <div className="w-10 h-10 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
                  <Activity className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <span className="text-xs font-semibold text-slate-500 block">{t('stats.loadStatusTitle')}</span>
                  <div className="text-sm font-extrabold text-slate-900">
                    {t('stats.loadRatio')}{' '}
                    <span className={`font-black ${loadStatus.valueColor}`}>
                      {loadStatus.weeksCovered > 0 ? loadStatus.ratio.toFixed(2).replace('.', ',') : '-'}
                    </span>
                  </div>
                  {loadStatus.weeksCovered > 0 && (
                    <div className="text-[10px] text-slate-400 truncate">
                      {loadStatus.d7.toFixed(1).replace('.', ',')} km (7d) · {t('stats.avgPerWeek', { val: loadStatus.avg28.toFixed(1).replace('.', ',') })}
                    </div>
                  )}
                </div>
              </div>
              <div className="text-right shrink-0">
                <span className={`text-[10px] font-extrabold px-2.5 py-1 rounded-full border inline-block ${loadStatus.color}`}>
                  {loadStatus.label}
                </span>
              </div>
            </section>

            {/* Runs History Section */}
            <section className="space-y-3">
              <div className="flex items-center justify-between px-1 gap-2">
                <div className="flex items-center gap-2 min-w-0 flex-wrap">
                  <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400">{t('history.title')}</h2>
                  <span className="text-[11px] font-semibold text-slate-500 shrink-0">
                    {!hasActiveFilters
                      ? `${runs.length}`
                      : `${filteredRuns.length}/${runs.length}`}
                  </span>
                  {runs.some(r => r.source === 'strava_api') && (
                    <a
                      href="https://www.strava.com"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[10px] font-semibold text-slate-500 hover:text-[#FC5200] shrink-0"
                    >
                      {t('history.poweredBy')} <span className="font-bold text-[#FC5200]">Strava</span>
                    </a>
                  )}
                </div>
                {runs.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setHistorySelectionMode(v => !v)}
                    className={`px-2.5 py-1 rounded-xl text-[11px] font-bold inline-flex items-center gap-1 border transition-all shrink-0 ${
                      historySelectionMode
                        ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                        : 'bg-white text-blue-700 border-blue-200 hover:bg-blue-50'
                    }`}
                  >
                    <ListChecks className="w-3.5 h-3.5" />
                    <span>{historySelectionMode ? t('history.done') : t('history.selectForAi')}</span>
                  </button>
                )}
              </div>

              {sortedRuns.length > 0 && (
                <div className="space-y-2.5">
                  {/* Search + Toggle Advanced Filters */}
                  <div className="flex items-center gap-2">
                    <div className="relative flex-1">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        placeholder={t('history.searchPlaceholder')}
                        value={searchQuery}
                        onChange={e => setSearchQuery(e.target.value)}
                        className="w-full bg-white border border-slate-200 rounded-xl pl-8 pr-8 py-2 text-xs font-semibold text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-blue-500"
                      />
                      {searchQuery && (
                        <button
                          type="button"
                          onClick={() => setSearchQuery('')}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                          title={t('history.clearSearch')}
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowAdvancedFilters(v => !v)}
                      className={`px-3 py-2 rounded-xl border text-xs font-bold flex items-center space-x-1.5 transition-all shrink-0 ${
                        showAdvancedFilters || activeAdvancedFilterCount > 0
                          ? 'bg-blue-50 text-blue-700 border-blue-200'
                          : 'bg-white text-slate-600 border-slate-200 hover:border-blue-300'
                      }`}
                      title={t('history.filtersTitle')}
                    >
                      <SlidersHorizontal className="w-3.5 h-3.5" />
                      <span>{t('history.filters')}</span>
                      {activeAdvancedFilterCount > 0 && (
                        <span className="bg-blue-600 text-white text-[10px] font-bold px-1.5 py-0.5 rounded-full leading-none">
                          {activeAdvancedFilterCount}
                        </span>
                      )}
                    </button>
                  </div>

                  {/* Quick Type Filters */}
                  <div className="flex flex-wrap gap-1.5 px-0.5">
                    {(['Todos', 'Longão', 'Intervalado', 'Prova'] as const).map(filterOpt => {
                      const active = historyFilter === filterOpt;
                      const count = filterCounts[filterOpt];
                      return (
                        <button
                          key={filterOpt}
                          type="button"
                          onClick={() => setHistoryFilter(filterOpt)}
                          className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-all flex items-center space-x-1.5 ${
                            active
                              ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                              : 'bg-white text-slate-600 border-slate-200 hover:border-blue-300 hover:text-blue-600'
                          }`}
                        >
                          <span>{txWorkoutType(filterOpt)}</span>
                          <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full leading-none ${active ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-500'}`}>
                            {count}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Collapsible Advanced Filters Panel */}
                  {showAdvancedFilters && (
                    <div className="bg-white rounded-2xl p-3.5 border border-slate-200/80 shadow-xs space-y-2.5 animate-in fade-in">
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="block text-[10px] font-bold text-slate-500 mb-1 uppercase tracking-wider">{t('history.sortBy')}</label>
                          <select
                            value={sortOption}
                            onChange={e => setSortOption(e.target.value as 'recent' | 'distance_desc' | 'pace_asc' | 'elevation_desc')}
                            className="w-full bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1.5 text-xs font-semibold text-slate-800 focus:outline-none focus:border-blue-500"
                          >
                            <option value="recent">{t('history.sortRecent')}</option>
                            <option value="distance_desc">{t('history.sortDistance')}</option>
                            <option value="pace_asc">{t('history.sortPace')}</option>
                            <option value="elevation_desc">{t('history.sortElevation')}</option>
                          </select>
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold text-slate-500 mb-1 uppercase tracking-wider">{t('history.shoeFilter')}</label>
                          <select
                            value={filterShoeId}
                            onChange={e => setFilterShoeId(e.target.value)}
                            className="w-full bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1.5 text-xs font-semibold text-slate-800 focus:outline-none focus:border-blue-500"
                          >
                            <option value="all">{t('history.allShoes')}</option>
                            {shoes.map(s => (
                              <option key={s.id} value={s.id}>
                                {s.nickname ? `${s.brand} ${s.name} (${s.nickname})` : `${s.brand} ${s.name}`}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="block text-[10px] font-bold text-slate-500 mb-1 uppercase tracking-wider">{t('history.startDate')}</label>
                          <input
                            type="date"
                            value={filterStartDate}
                            onChange={e => setFilterStartDate(e.target.value)}
                            className="w-full bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1.5 text-xs font-semibold text-slate-800 focus:outline-none focus:border-blue-500"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold text-slate-500 mb-1 uppercase tracking-wider">Data final</label>
                          <input
                            type="date"
                            value={filterEndDate}
                            onChange={e => setFilterEndDate(e.target.value)}
                            className="w-full bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1.5 text-xs font-semibold text-slate-800 focus:outline-none focus:border-blue-500"
                          />
                        </div>
                      </div>
                      {hasActiveFilters && (
                        <div className="flex justify-end pt-0.5">
                          <button
                            type="button"
                            onClick={clearAllFilters}
                            className="text-[11px] font-bold text-blue-600 hover:text-blue-800 hover:underline"
                          >
                            Limpar todos os filtros
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {sortedRuns.length === 0 ? (
                <div className="bg-white rounded-3xl p-8 text-center border border-slate-200/80 shadow-sm space-y-3">
                  <div className="w-14 h-14 rounded-2xl bg-blue-50 flex items-center justify-center mx-auto text-blue-600">
                    <Footprints className="w-7 h-7" />
                  </div>
                  <div>
                    <h3 className="font-bold text-slate-900 text-base">Nenhuma corrida cadastrada</h3>
                    <p className="text-xs text-slate-500 mt-1 max-w-xs mx-auto">
                      Comece registrando seu primeiro treino ou crie uma planilha inteligente com o Treinador IA.
                    </p>
                  </div>
                  <div className="flex justify-center space-x-2 pt-2">
                    <button
                      onClick={() => openAddModal()}
                      className="bg-blue-600 text-white font-semibold px-4 py-2.5 rounded-xl text-xs inline-flex items-center space-x-1.5 shadow-md shadow-blue-600/20"
                    >
                      <Plus className="w-4 h-4" />
                      <span>Adicionar Corrida</span>
                    </button>
                    <button
                      onClick={() => setActiveTab('coach')}
                      className="bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold px-4 py-2.5 rounded-xl text-xs inline-flex items-center space-x-1.5"
                    >
                      <Sparkles className="w-4 h-4 text-amber-500" />
                      <span>Treinador IA</span>
                    </button>
                  </div>
                </div>
              ) : filteredRuns.length === 0 ? (
                <div className="bg-white rounded-3xl p-6 text-center border border-slate-200/80 shadow-sm space-y-2.5">
                  <p className="text-xs font-semibold text-slate-600">
                    Nenhuma corrida encontrada com os filtros aplicados.
                  </p>
                  <button
                    type="button"
                    onClick={clearAllFilters}
                    className="bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold px-4 py-2 rounded-xl text-xs transition-colors"
                  >
                    Limpar filtros e ver todas
                  </button>
                </div>
              ) : (
                <RunCalendarFilter
                  runs={filteredRuns}
                  onSelectRun={setSplitsRun}
                  onGenerateWorkoutPlan={(run, mode) => void handleGenerateWorkoutPlan(run, mode)}
                  renderRunList={visibleRuns => (
                    <div className="space-y-3">
                      {visibleRuns.map(run => {
                    const badge = TYPE_COLORS[run.type] || TYPE_COLORS['Treino'];
                    const [y, m, d] = run.date.split('-');
                    const formattedDate = `${d}/${m}/${y}`;
                    const runShoe = run.shoeId ? shoesById.get(run.shoeId) : undefined;
                    const gapPace =
                      run.elevationGain && run.elevationGain > 0
                        ? calculateGapPace(run.paceSeconds, run.distance, run.elevationGain)
                        : undefined;

                    const isSelectedForPlan = selectedPlanRunIds.includes(run.id);

                    return (
                      <div
                        key={run.id}
                        className={`rounded-3xl p-4 border shadow-sm transition-all flex flex-col space-y-3 ${
                          historySelectionMode && isSelectedForPlan
                            ? 'bg-blue-50/40 border-blue-400 ring-2 ring-blue-500/20'
                            : 'bg-white border-slate-200/80 hover:border-blue-300'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center space-x-2.5 min-w-0">
                            {historySelectionMode && (
                              <button
                                type="button"
                                onClick={() => togglePlanRunId(run.id)}
                                className={`p-1 rounded-lg transition-colors shrink-0 ${
                                  isSelectedForPlan
                                    ? 'text-blue-600 hover:text-blue-700'
                                    : 'text-slate-300 hover:text-slate-500'
                                }`}
                                aria-label={isSelectedForPlan ? 'Desmarcar corrida para planilha' : 'Marcar corrida para planilha'}
                              >
                                {isSelectedForPlan ? (
                                  <CheckSquare className="w-5 h-5" />
                                ) : (
                                  <Square className="w-5 h-5" />
                                )}
                              </button>
                            )}
                            <div className="w-11 h-11 rounded-2xl bg-slate-100 border border-slate-200 flex flex-col items-center justify-center text-blue-600 shrink-0">
                              <span className="text-xs font-bold leading-none">{d}</span>
                              <span className="text-[9px] font-bold uppercase tracking-tighter text-slate-400">{['jan','fev','mar','abr','mai','jun','jul','ago','set','out','nov','dez'][parseInt(m)-1]}</span>
                            </div>
                            <div className="min-w-0">
                              <div className="flex items-center flex-wrap gap-1.5">
                                <span className="text-base font-extrabold text-slate-900">{formatDistance(run.distance)}</span>
                                <span className={`inline-flex items-center gap-1 text-[10px] font-bold px-2.5 py-0.5 rounded-full border ${badge.bg} ${badge.text} ${badge.border}`}>
                                  {run.type === 'Trail' && <Mountain className="w-2.5 h-2.5" />}
                                  {run.type}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => handleQuickToggleRunCategory(run.id)}
                                  className={`inline-flex items-center gap-1 text-[10px] font-extrabold px-2 py-0.5 rounded-full border transition-colors cursor-pointer ${
                                    run.type === 'Trail'
                                      ? 'bg-emerald-600 text-white border-emerald-600 hover:bg-emerald-700'
                                      : 'bg-slate-100 text-slate-600 border-slate-200 hover:bg-emerald-50 hover:text-emerald-800 hover:border-emerald-300'
                                  }`}
                                  title={run.type === 'Trail' ? 'Alterar categoria para Run (Asfalto)' : 'Alterar categoria para Trail (Trilha/Montanha)'}
                                >
                                  {run.type === 'Trail' ? '⛰️ Trail ⇄ Run' : '🏃 Run ⇄ Trail'}
                                </button>
                                {(run.type === 'Trail' || (run.elevationGain !== undefined && run.elevationGain >= 40)) &&
                                  run.elevationGain !== undefined &&
                                  run.elevationGain > 0 && (
                                    <span
                                      className="inline-flex items-center gap-0.5 text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200"
                                      title={`Altimetria acumulada (${Math.round(run.elevationGain / Math.max(0.1, run.distance))} m/km)`}
                                    >
                                      <Mountain className="w-2.5 h-2.5" />+{run.elevationGain}m D+
                                    </span>
                                  )}
                              </div>
                              <div className="text-xs font-medium text-slate-400 flex items-center flex-wrap gap-x-2 mt-0.5">
                                <span>{formattedDate}{run.startTime ? ` · ${run.startTime}` : ''}</span>
                                <span>•</span>
                                <span>Tempo: {formatTime(run.timeSeconds)}</span>
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center space-x-0.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => setSplitsRun(run)}
                              className="p-2 text-indigo-500 hover:text-indigo-700 hover:bg-indigo-50 rounded-xl transition-colors"
                              title="Ver parciais (splits km a km)"
                            >
                              <ListOrdered className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setSocialShareRun(run)}
                              className="p-2 text-blue-500 hover:text-blue-700 hover:bg-blue-50 rounded-xl transition-colors"
                              title="Compartilhar Corrida"
                            >
                              <Share2 className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => openEditModal(run)}
                              className="p-2 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-xl transition-colors"
                              title="Editar"
                            >
                              <Edit3 className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteId(run.id)}
                              className="p-2 text-rose-500 hover:text-rose-700 hover:bg-rose-50 rounded-xl transition-colors"
                              title="Excluir"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>

                        {(run.elevationGain !== undefined || run.temperature !== undefined || run.weather || run.avgHr !== undefined || run.maxHr !== undefined || run.avgCadence !== undefined || run.avgWatts !== undefined || runShoe) && (
                          <div className="flex flex-wrap items-center gap-1.5">
                            {runShoe && (
                              <span className="inline-flex items-center space-x-1.5 text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200">
                                <span
                                  className="w-2 h-2 rounded-full shrink-0"
                                  style={{ backgroundColor: runShoe.color || '#2563eb' }}
                                />
                                <span className="truncate max-w-[140px]">
                                  {runShoe.nickname || `${runShoe.brand} ${runShoe.name}`}
                                </span>
                              </span>
                            )}
                            {(run.avgHr !== undefined || run.maxHr !== undefined) && (
                              <span className="inline-flex items-center space-x-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-100">
                                <Heart className="w-3 h-3" />
                                <span>
                                  {run.avgHr !== undefined && run.maxHr !== undefined
                                    ? `${run.avgHr} / ${run.maxHr} bpm`
                                    : run.avgHr !== undefined
                                      ? `FC méd. ${run.avgHr} bpm`
                                      : `FC máx. ${run.maxHr} bpm`}
                                </span>
                              </span>
                            )}
                            {run.avgCadence !== undefined && (
                              <span className="inline-flex items-center space-x-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-cyan-50 text-cyan-700 border border-cyan-100">
                                <Footprints className="w-3 h-3" />
                                <span>{run.avgCadence} spm</span>
                              </span>
                            )}
                            {run.avgWatts !== undefined && (
                              <span className="inline-flex items-center space-x-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-violet-50 text-violet-700 border border-violet-100">
                                <Zap className="w-3 h-3" />
                                <span>{run.avgWatts} W</span>
                              </span>
                            )}
                            {run.elevationGain !== undefined && run.elevationGain > 0 && (
                              <span className="inline-flex items-center space-x-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-100">
                                <Mountain className="w-3 h-3" />
                                <span>+{run.elevationGain} m</span>
                              </span>
                            )}
                            {run.temperature !== undefined && (
                              <span className="inline-flex items-center space-x-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-orange-50 text-orange-700 border border-orange-100">
                                <Thermometer className="w-3 h-3" />
                                <span>{String(run.temperature).replace('.', ',')}°C</span>
                              </span>
                            )}
                            {run.weather === 'Sol' && (
                              <span className="inline-flex items-center space-x-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200">
                                <Sun className="w-3 h-3" />
                                <span>Sol</span>
                              </span>
                            )}
                            {run.weather === 'Chuva' && (
                              <span className="inline-flex items-center space-x-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-sky-50 text-sky-700 border border-sky-200">
                                <CloudRain className="w-3 h-3" />
                                <span>Chuva</span>
                              </span>
                            )}
                            {run.weather === 'Vento' && (
                              <span className="inline-flex items-center space-x-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-teal-50 text-teal-700 border border-teal-200">
                                <Wind className="w-3 h-3" />
                                <span>Vento</span>
                              </span>
                            )}
                          </div>
                        )}

                        {(run.laps && run.laps.length > 0 || run.warmup || run.cooldown) && (
                          <div className="bg-slate-50 rounded-2xl p-2.5 border border-slate-100 space-y-1.5 text-xs">
                            {run.warmup && (
                              <div className="text-[11px] font-semibold text-slate-600 bg-blue-50/70 border border-blue-100 px-2 py-1 rounded-lg flex items-center justify-between">
                                <span>Aquecimento: {run.warmup.distanceKm >= 1 ? `${run.warmup.distanceKm.toFixed(1)}km` : `${Math.round(run.warmup.distanceKm * 1000)}m`} ({formatTime(run.warmup.timeSeconds)})</span>
                                <span className="text-blue-700 font-bold">{formatPaceInput(run.warmup.timeSeconds / run.warmup.distanceKm)}/km</span>
                              </div>
                            )}
                            {run.laps && run.laps.length > 0 && (
                              <>
                                <div className="flex items-center justify-between text-[11px] font-bold text-slate-600 pt-0.5">
                                  <span>{run.laps.length} tiros / voltas</span>
                                  <span className="text-emerald-600">Pace máx: {formatPace(Math.min(...run.laps.map(l => l.paceSeconds)))}</span>
                                </div>
                                <div className="flex flex-wrap gap-1">
                                  {run.laps.map((lap, lIdx) => (
                                    <span key={lIdx} className="bg-white border border-slate-200 px-2 py-0.5 rounded-lg text-[10px] font-semibold text-slate-700">
                                      #{lIdx + 1}: {lap.distanceKm >= 1 ? `${lap.distanceKm.toFixed(1)}km` : `${Math.round(lap.distanceKm * 1000)}m`} ({formatTime(lap.timeSeconds)} · {formatPaceInput(lap.paceSeconds)})
                                    </span>
                                  ))}
                                </div>
                              </>
                            )}
                            {run.cooldown && (
                              <div className="text-[11px] font-semibold text-slate-600 bg-amber-50/70 border border-amber-100 px-2 py-1 rounded-lg flex items-center justify-between pt-0.5">
                                <span>Desaceleração: {run.cooldown.distanceKm >= 1 ? `${run.cooldown.distanceKm.toFixed(1)}km` : `${Math.round(run.cooldown.distanceKm * 1000)}m`} ({formatTime(run.cooldown.timeSeconds)})</span>
                                <span className="text-amber-800 font-bold">{formatPaceInput(run.cooldown.timeSeconds / run.cooldown.distanceKm)}/km</span>
                              </div>
                            )}
                          </div>
                        )}

                        {photosByRun[run.id] && photosByRun[run.id].length > 0 && (
                          <div className="space-y-1.5">
                            <div className="flex items-center space-x-1 text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                              <Camera className="w-3 h-3" />
                              <span>
                                {photosByRun[run.id].length}{' '}
                                {photosByRun[run.id].length === 1 ? 'foto' : 'fotos'}
                              </span>
                            </div>
                            <div className={`grid gap-1.5 ${photosByRun[run.id].length === 1 ? 'grid-cols-1' : photosByRun[run.id].length === 2 ? 'grid-cols-2' : 'grid-cols-4'}`}>
                              {photosByRun[run.id].slice(0, 4).map((photo, pIdx) => {
                                const extra = pIdx === 3 ? photosByRun[run.id].length - 4 : 0;
                                return (
                                  <button
                                    key={photo.id}
                                    type="button"
                                    onClick={() =>
                                      setLightboxState({
                                        photos: photosByRun[run.id],
                                        index: pIdx,
                                        title: `${formatDistance(run.distance)} · ${formattedDate}`,
                                        runId: run.id,
                                      })
                                    }
                                    className={`relative rounded-2xl overflow-hidden border border-slate-200 hover:border-blue-400 transition-all group ${
                                      photosByRun[run.id].length === 1 ? 'h-44' : 'aspect-square'
                                    }`}
                                  >
                                    <img
                                      src={photo.dataUrl}
                                      alt={photo.name || `Foto ${pIdx + 1} da corrida`}
                                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                                    />
                                    {extra > 0 && (
                                      <div className="absolute inset-0 bg-slate-900/60 flex items-center justify-center text-white font-extrabold text-sm">
                                        +{extra}
                                      </div>
                                    )}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        )}

                        <div className="flex items-center justify-between gap-2 pt-2.5 border-t border-slate-100 text-xs">
                          <div className="flex items-center flex-wrap gap-x-2 gap-y-1">
                            <button
                              type="button"
                              onClick={() => setSplitsRun(run)}
                              className="flex items-center space-x-1 text-blue-600 hover:text-blue-800 font-bold"
                            >
                              <Clock className="w-3.5 h-3.5" />
                              <span>{t('history.pacePrefix')}: {formatPace(run.paceSeconds)}</span>
                            </button>
                            {gapPace !== undefined && (
                              <span
                                className="text-[10px] font-extrabold text-indigo-700 bg-indigo-50 border border-indigo-100 px-2 py-0.5 rounded-full"
                                title={t('history.gapTooltip')}
                              >
                                GAP {formatPaceInput(gapPace)}/km
                              </span>
                            )}
                            {run.elevationGain !== undefined &&
                              run.elevationGain >= 40 && (
                                <span
                                  className="text-[10px] font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full"
                                  title="Quilometragem equivalente ajustada (Naismith: Km + D+/100)"
                                >
                                  Eq. {(run.distance + run.elevationGain / 100).toFixed(1).replace('.', ',')} km
                                </span>
                              )}
                            {run.source === 'strava_api' && (
                              <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-[#FC4C02]/10 border border-[#FC4C02]/25 text-[9.5px] font-black uppercase tracking-wide text-[#FC4C02]">
                                Powered by STRAVA
                              </span>
                            )}
                            {isSafeStravaUrl(run.stravaUrl) && (
                              <a
                                href={run.stravaUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center space-x-1 text-[11px] font-bold underline text-[#FC4C02] hover:opacity-80"
                              >
                                <ExternalLink className="w-3 h-3" />
                                <span>{t('history.viewOnStrava')}</span>
                              </a>
                            )}
                          </div>
                          {run.notes && (
                            <div className="text-slate-500 italic truncate max-w-[140px]" title={run.notes}>
                              "{run.notes}"
                            </div>
                          )}
                        </div>

                        <div className="grid grid-cols-2 gap-1.5 pt-1">
                          <button
                            type="button"
                            onClick={() => void handleGenerateWorkoutPlan(run, 'trail')}
                            className="py-1.5 px-2.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-900 border border-emerald-200 text-[10.5px] font-bold inline-flex items-center justify-center gap-1 transition-colors cursor-pointer truncate"
                            title="Gerar Planilha/Instrução Trail para este treino"
                          >
                            <span>⛰️</span>
                            <span className="truncate">Instrução Trail</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleGenerateWorkoutPlan(run, 'run')}
                            className="py-1.5 px-2.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-900 border border-indigo-200 text-[10.5px] font-bold inline-flex items-center justify-center gap-1 transition-colors cursor-pointer truncate"
                            title="Gerar Planilha/Instrução Run para este treino"
                          >
                            <span>🏃</span>
                            <span className="truncate">Instrução Run</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                    </div>
                  )}
                />
              )}
            </section>

            {/* Conta Google & Backup na Nuvem (Cloud SQL) */}
            <CloudAccountCard
              runs={runs}
              onMergeCloudRuns={handleCloudRunsMerged}
            />

            {/* Sincronização Automática Strava (OAuth 2.0 — desacoplada do perfil nativo) */}
            <StravaConnectCard
              onSyncedRuns={handleStravaApiRunsMerged}
              onAthleteLoaded={athlete => setStravaAthlete(athlete)}
              onRequireAuth={() => setIsProfileModalOpen(true)}
              authRefreshSignal={isCloudSessionActive ? 1 : 0}
            />

            {/* Importar arquivos de treino (FIT / TCX / GPX / CSV) */}
            <section className="bg-white rounded-3xl p-5 border border-slate-200/90 shadow-sm space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center space-x-2.5">
                  <div className="w-8 h-8 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center shrink-0 border border-slate-200/80">
                    <FileUp className="w-4 h-4" />
                  </div>
                  <div>
                    <h2 className="text-sm font-bold text-slate-900">{t('strava.fileCardTitle')}</h2>
                    <p className="text-[11px] text-slate-500">{t('strava.fileCardDesc')}</p>
                  </div>
                </div>
              </div>

              <input
                ref={stravaInputRef}
                type="file"
                accept=".fit,.tcx,.gpx,.csv,application/gpx+xml,application/vnd.garmin.tcx+xml,text/csv,application/octet-stream"
                multiple
                onChange={handleStravaFiles}
                className="hidden"
              />

              <button
                type="button"
                onClick={() => stravaInputRef.current?.click()}
                className="w-full flex items-center justify-center space-x-2 bg-slate-800 hover:bg-slate-900 active:bg-slate-950 text-white py-2.5 px-4 rounded-xl text-xs font-bold transition-all shadow-sm active:scale-[0.99] cursor-pointer"
              >
                <FileUp className="w-4 h-4" />
                <span>{t('strava.fileSelectBtn')}</span>
              </button>

              <p className="text-[11px] text-slate-500 leading-relaxed text-center">
                {t('strava.fileCardNote')}
              </p>

              {stravaFeedback && (
                <div className={`text-xs px-3 py-2 rounded-xl border flex items-center space-x-2 ${stravaFeedback.type === 'success' ? 'bg-emerald-50 border-emerald-200 text-emerald-700' : 'bg-rose-50 border-rose-200 text-rose-700'}`}>
                  {stravaFeedback.type === 'success' ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                  ) : (
                    <AlertCircle className="w-4 h-4 shrink-0" />
                  )}
                  <span>{stravaFeedback.text}</span>
                </div>
              )}
            </section>

            {/* Backup Local Card */}
            <section className="bg-white rounded-3xl p-5 border border-slate-200/80 shadow-sm space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center space-x-2.5">
                  <div className="w-8 h-8 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
                    <HardDrive className="w-4 h-4" />
                  </div>
                  <div>
                    <h2 className="text-sm font-bold text-slate-900">Backup no Celular</h2>
                    <p className="text-[11px] text-slate-500">Salve ou restaure seus dados em arquivo local (.json)</p>
                  </div>
                </div>
              </div>

              <input
                ref={fileInputRef}
                type="file"
                accept="application/json,.json"
                onChange={handleImportFile}
                className="hidden"
              />

              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={handleExportBackup}
                  className="flex items-center justify-center space-x-1.5 bg-slate-900 hover:bg-slate-800 text-white py-2.5 px-3 rounded-xl text-xs font-bold transition-all active:scale-95"
                >
                  <Download className="w-4 h-4" />
                  <span>Exportar Backup</span>
                </button>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="flex items-center justify-center space-x-1.5 bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-200 py-2.5 px-3 rounded-xl text-xs font-bold transition-all active:scale-95"
                >
                  <Upload className="w-4 h-4" />
                  <span>Importar Backup</span>
                </button>
              </div>

              {totalSavedPhotos > 0 && (
                <label className="flex items-center space-x-2 text-[11px] font-semibold text-slate-600 cursor-pointer pt-0.5">
                  <input
                    type="checkbox"
                    checked={includePhotosInBackup}
                    onChange={e => setIncludePhotosInBackup(e.target.checked)}
                    className="w-3.5 h-3.5 rounded accent-blue-600"
                  />
                  <span>
                    Incluir {totalSavedPhotos} {totalSavedPhotos === 1 ? 'foto salva' : 'fotos salvas'} ao exportar backup
                  </span>
                </label>
              )}

              {backupFeedback && (
                <div className={`text-xs px-3 py-2 rounded-xl border flex items-center space-x-2 ${backupFeedback.type === 'success' ? 'bg-emerald-50 border-emerald-200 text-emerald-700' : 'bg-rose-50 border-rose-200 text-rose-700'}`}>
                  {backupFeedback.type === 'success' ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                  ) : (
                    <AlertCircle className="w-4 h-4 shrink-0" />
                  )}
                  <span>{backupFeedback.text}</span>
                </div>
              )}
            </section>
          </>
        ) : activeTab === 'feed' ? (
          <FeedTab
            runs={runs}
            photosByRun={photosByRun}
            userProfile={userProfile}
            athleteName={athleteMeta.name || stravaAthlete?.name || ''}
            athleteAvatarUrl={athleteAvatarUrl}
            isProfileComplete={isAthleteProfileComplete(athleteMeta)}
            isCloudSessionActive={isCloudSessionActive}
            monthlyGoal={monthlyGoal}
            weeklyGoal={weeklyGoal}
            monthKm={stats.monthKm}
            weekKm={stats.weekKm}
            monthElevation={stats.monthElevation}
            unlockedBadges={unlockedBadges}
            onSelectRun={setSplitsRun}
            onShareRun={setSocialShareRun}
            onGenerateWorkoutPlan={(run, mode) => void handleGenerateWorkoutPlan(run, mode)}
            onOpenBadges={() => setIsBadgesModalOpen(true)}
            onOpenProfile={() => setIsProfileModalOpen(true)}
            onOpenAddRun={() => openAddModal()}
            onOpenLightbox={(photos, index, title, runId) =>
              setLightboxState({ photos, index, title, runId })
            }
          />
        ) : activeTab === 'trail' ? (
          <TrailModePanel
            runs={runs}
            userProfile={userProfile}
            onOpenRunDetails={run => setSplitsRun(run)}
            onNewTrailRun={() => openAddModal({ type: 'Trail' })}
          />
        ) : (
          /* AI Coach Tab */
          <div className="space-y-4 animate-in fade-in">
            <div ref={coachFormRef} className="bg-white rounded-3xl p-5 border border-slate-200/80 shadow-sm space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center space-x-3 min-w-0">
                  <div className="w-11 h-11 rounded-2xl bg-blue-50 border border-blue-200 flex items-center justify-center text-blue-600 shadow-xs shrink-0">
                    <RoadIcon className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <h2 className="text-base font-bold text-slate-900">{t('coach.title')}</h2>
                    <p className="text-xs text-slate-500 truncate">{athleteMeta.name || t('coach.subtitle')}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setIsProfileModalOpen(true)}
                  className="shrink-0 rounded-full hover:ring-2 hover:ring-blue-500/40 transition-all cursor-pointer"
                  title="Editar foto e nome do atleta"
                  aria-label="Editar foto e nome do atleta"
                >
                  {athleteAvatarUrl ? (
                    <img
                      src={athleteAvatarUrl}
                      alt={athleteMeta.name || 'Atleta'}
                      className="w-10 h-10 rounded-full object-cover border border-slate-200 shadow-xs"
                    />
                  ) : getAthleteInitials(athleteMeta.name) ? (
                    <span className="w-10 h-10 rounded-full bg-gradient-to-br from-blue-600 to-indigo-600 text-white text-xs font-extrabold flex items-center justify-center shadow-xs">
                      {getAthleteInitials(athleteMeta.name)}
                    </span>
                  ) : (
                    <span className="w-10 h-10 rounded-full bg-slate-100 text-slate-500 border border-slate-200 flex items-center justify-center">
                      <Camera className="w-4 h-4" />
                    </span>
                  )}
                </button>
              </div>

              <div className="bg-slate-50 border border-slate-200/80 rounded-2xl p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                    {t('coach.syncedData')}
                  </span>
                  <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${syncPreview.runsCount > 0 ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-amber-50 text-amber-700 border border-amber-200'}`}>
                    {syncPreview.runsCount > 0
                      ? syncPreview.isCustomSelection
                        ? t('coach.customSelection', { count: syncPreview.runsCount, total: syncPreview.totalAvailableRuns })
                        : t('coach.biometricsAll')
                      : t('coach.biometricsOnly')}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2 text-[11px]">
                  <div className="bg-white rounded-xl px-2.5 py-2 border border-slate-200/70">
                    <span className="text-slate-400 block">{t('coach.bmiMaxHr')}</span>
                    <strong className="text-slate-800">
                      {syncPreview.bmi.toFixed(1).replace('.', ',')} ({syncPreview.bmiCategory}) · {syncPreview.maxHr} bpm{syncPreview.hrIsObserved ? ` (${t('coach.measured')})` : ''}
                    </strong>
                  </div>
                  <div className="bg-white rounded-xl px-2.5 py-2 border border-slate-200/70">
                    <span className="text-slate-400 block">
                      {syncPreview.isCustomSelection ? t('coach.selected') : t('coach.diary')} ({t('stats.runsCount', { count: syncPreview.runsCount })})
                    </span>
                    <strong className="text-slate-800">
                      {syncPreview.runsCount > 0
                        ? `${formatPace(syncPreview.recentAvgPace)} · ${syncPreview.weeklyVol28.toFixed(1).replace('.', ',')} km/sem`
                        : syncPreview.isCustomSelection
                          ? t('coach.selectBelow')
                          : t('coach.registerToCalibrate')}
                    </strong>
                  </div>
                  {syncPreview.runsCount > 0 && (
                    <div className="col-span-2 bg-white rounded-xl px-2.5 py-1.5 border border-slate-200/70 flex flex-wrap items-center justify-between gap-2 text-[10px] font-semibold text-slate-600">
                      <span>{t('coach.volumeAnalyzed')} <strong className="text-slate-900">{syncPreview.totalKm.toFixed(1).replace('.', ',')} km</strong></span>
                      {syncPreview.totalElevation > 0 && (
                        <span>D+: <strong className="text-slate-900">{syncPreview.totalElevation} m</strong></span>
                      )}
                      {syncPreview.lapsCount > 0 && (
                        <span>{t('coach.shotsLaps')} <strong className="text-indigo-700">{syncPreview.lapsCount}</strong></span>
                      )}
                    </div>
                  )}
                  <div className="col-span-2 bg-white rounded-xl px-2.5 py-2 border border-slate-200/70 flex items-center justify-between gap-2">
                    <span className="text-slate-400 shrink-0">{t('coach.goalRead')}</span>
                    <strong className={`text-right ${syncPreview.goalPreview.hasPace ? 'text-blue-600' : 'text-slate-600'}`}>
                      {syncPreview.goalPreview.label || t('coach.goalHint')}
                    </strong>
                  </div>
                </div>

                {/* Base de corridas selector */}
                {sortedRuns.length > 0 && (
                  <div className="pt-2 border-t border-slate-200/70 space-y-2.5">
                    <div className="grid grid-cols-2 bg-slate-200/70 p-0.5 rounded-xl border border-slate-200">
                      <button
                        type="button"
                        onClick={() => {
                          setPlanRunSelectionMode('all');
                          setAiError('');
                        }}
                        className={`py-1.5 px-2 rounded-lg text-[11px] font-bold transition-all ${
                          planRunSelectionMode === 'all'
                            ? 'bg-white text-blue-600 shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {t('coach.allRuns', { count: sortedRuns.length })}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setPlanRunSelectionMode('selected');
                          setAiError('');
                        }}
                        className={`py-1.5 px-2 rounded-lg text-[11px] font-bold transition-all ${
                          planRunSelectionMode === 'selected'
                            ? 'bg-white text-blue-600 shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {t('coach.selectRuns', { count: validSelectedCount })}
                      </button>
                    </div>

                    {planRunSelectionMode === 'selected' && (
                      <div className="space-y-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={selectAllPlanRuns}
                            className="px-2 py-1 rounded-lg bg-white border border-slate-200 text-[10px] font-bold text-slate-700 hover:border-blue-300 hover:text-blue-700"
                          >
                            {t('coach.all')}
                          </button>
                          <button
                            type="button"
                            onClick={selectPlanRunsLast4Weeks}
                            className="px-2 py-1 rounded-lg bg-white border border-slate-200 text-[10px] font-bold text-slate-700 hover:border-blue-300 hover:text-blue-700"
                          >
                            {t('coach.last4Weeks')}
                          </button>
                          <button
                            type="button"
                            onClick={selectPlanRunsKeyWorkouts}
                            className="px-2 py-1 rounded-lg bg-white border border-slate-200 text-[10px] font-bold text-slate-700 hover:border-blue-300 hover:text-blue-700"
                          >
                            {t('coach.keyWorkouts')}
                          </button>
                          <button
                            type="button"
                            onClick={clearPlanRunSelection}
                            className="px-2 py-1 rounded-lg bg-white border border-slate-200 text-[10px] font-bold text-rose-600 hover:border-rose-300"
                          >
                            {t('coach.clear')}
                          </button>
                        </div>

                        <div className="max-h-56 overflow-y-auto space-y-1.5 pr-1">
                          {sortedRuns.map(run => {
                            const checked = selectedPlanRunIds.includes(run.id);
                            const [, m, d] = run.date.split('-');
                            const yShort = run.date.slice(2, 4);
                            const badge = TYPE_COLORS[run.type] || TYPE_COLORS['Treino'];
                            return (
                              <button
                                key={run.id}
                                type="button"
                                onClick={() => togglePlanRunId(run.id)}
                                className={`w-full text-left flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl border transition-all ${
                                  checked
                                    ? 'bg-blue-50/70 border-blue-300'
                                    : 'bg-white border-slate-200/80 hover:border-slate-300'
                                }`}
                              >
                                <div className="flex items-center gap-2 min-w-0">
                                  {checked ? (
                                    <CheckSquare className="w-4 h-4 text-blue-600 shrink-0" />
                                  ) : (
                                    <Square className="w-4 h-4 text-slate-300 shrink-0" />
                                  )}
                                  <div className="min-w-0">
                                    <div className="flex items-center gap-1.5 flex-wrap">
                                      <span className="text-[11px] font-extrabold text-slate-900">
                                        {d}/{m}/{yShort}
                                      </span>
                                      <span className="text-[11px] font-bold text-slate-700">
                                        {formatDistance(run.distance)}
                                      </span>
                                      <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded-full border ${badge.bg} ${badge.text} ${badge.border}`}>
                                        {txWorkoutType(run.type)}
                                      </span>
                                    </div>
                                    <div className="flex items-center gap-2 text-[10px] text-slate-500 font-medium">
                                      <span>{formatPaceInput(run.paceSeconds)}/km</span>
                                      {run.avgHr ? <span>· {run.avgHr} bpm</span> : null}
                                      {run.elevationGain ? <span>· +{run.elevationGain}m</span> : null}
                                      {run.laps && run.laps.length > 0 ? <span>· {run.laps.length}</span> : null}
                                    </div>
                                  </div>
                                </div>
                              </button>
                            );
                          })}
                        </div>

                        <div className="flex items-center justify-between text-[10px] font-bold px-1">
                          <span className={validSelectedCount > 0 ? 'text-blue-700' : 'text-amber-700'}>
                            {t('coach.selectedOf', { count: validSelectedCount, total: sortedRuns.length })}
                          </span>
                          <span className="text-slate-600">
                            {selectedPlanKm.toFixed(1).replace('.', ',')} km
                          </span>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {aiError && (
                <div className="bg-rose-50 border border-rose-200 text-rose-700 px-3.5 py-2.5 rounded-2xl text-xs flex items-center space-x-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{aiError}</span>
                </div>
              )}

              <form onSubmit={handleGeneratePlan} className="space-y-3.5 pt-1">
                <div className="grid grid-cols-3 gap-2.5">
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">{t('coach.age')}</label>
                    <input
                      type="number"
                      required
                      min="12"
                      max="100"
                      value={userProfile.age}
                      onChange={e => setUserProfile({ ...userProfile, age: e.target.value })}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-slate-900 text-sm font-semibold focus:outline-none focus:border-blue-500 focus:bg-white transition-all"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">{t('coach.heightCm')}</label>
                    <input
                      type="number"
                      required
                      min="100"
                      max="250"
                      value={userProfile.height}
                      onChange={e => setUserProfile({ ...userProfile, height: e.target.value })}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-slate-900 text-sm font-semibold focus:outline-none focus:border-blue-500 focus:bg-white transition-all"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">{t('coach.weightKg')}</label>
                    <input
                      type="number"
                      required
                      step="0.1"
                      min="30"
                      max="250"
                      value={userProfile.weight}
                      onChange={e => setUserProfile({ ...userProfile, weight: e.target.value })}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-slate-900 text-sm font-semibold focus:outline-none focus:border-blue-500 focus:bg-white transition-all"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">{t('coach.currentLevel')}</label>
                    <select
                      value={userProfile.level}
                      onChange={e => setUserProfile({ ...userProfile, level: e.target.value })}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-slate-900 text-sm font-semibold focus:outline-none focus:border-blue-500 focus:bg-white transition-all"
                    >
                      <option value="Transição">{t('coach.levelTransition')}</option>
                      <option value="Iniciante">{t('coach.levelBeginner')}</option>
                      <option value="Intermediário">{t('coach.levelIntermediate')}</option>
                      <option value="Avançado">{t('coach.levelAdvanced')}</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">{t('coach.duration')}</label>
                    <select
                      value={userProfile.duration}
                      onChange={e => setUserProfile({ ...userProfile, duration: e.target.value as any })}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-slate-900 text-sm font-semibold focus:outline-none focus:border-blue-500 focus:bg-white transition-all"
                    >
                      <option value="weekly">{t('coach.weekly7')}</option>
                      <option value="monthly">{t('coach.monthly4')}</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">{t('coach.goalLabel')}</label>
                  <input
                    type="text"
                    required
                    placeholder={
                      userProfile.level === 'Transição'
                        ? t('coach.goalPlaceholderTransition')
                        : t('coach.goalPlaceholder')
                    }
                    value={userProfile.goal}
                    onChange={e => setUserProfile({ ...userProfile, goal: e.target.value })}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-slate-900 text-sm font-semibold focus:outline-none focus:border-blue-500 focus:bg-white transition-all"
                  />
                </div>

                <WeekdaySelector
                  value={normalizeAvailableDays(userProfile.availableDays, userProfile.daysPerWeek)}
                  onChange={nextDays =>
                    setUserProfile({
                      ...userProfile,
                      availableDays: nextDays,
                      daysPerWeek: String(nextDays.length),
                    })
                  }
                  accent="blue"
                  minDays={1}
                />

                <button
                  type="submit"
                  disabled={isGenerating}
                  className="w-full bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white font-bold py-3 px-4 rounded-2xl text-sm transition-all shadow-md shadow-blue-600/25 flex items-center justify-center space-x-2 disabled:opacity-50"
                >
                  {isGenerating ? (
                    <>
                      <Loader2 className="w-5 h-5 animate-spin" />
                      <span>{t('coach.generating')}</span>
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-5 h-5" />
                      <span>
                        {planRunSelectionMode === 'selected' && validSelectedCount > 0
                          ? t('coach.generateWithSelected', { count: validSelectedCount })
                          : t('coach.generateBtn')}
                      </span>
                    </>
                  )}
                </button>
              </form>
            </div>

            {/* Generated Plan Display */}
            {trainingPlan && (
              <div className="space-y-3.5 animate-in fade-in">
                <div className="bg-white rounded-3xl p-5 border border-blue-200 shadow-sm space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[10px] font-extrabold uppercase tracking-wider text-blue-700 bg-blue-50 px-2.5 py-1 rounded-full border border-blue-100">
                      {trainingPlan.analysis?.source === 'gemini' ? t('coach.aiPlanBadge') : t('coach.enginePlanBadge')}
                    </span>
                    {trainingPlan.analysis && (
                      <span className={`text-[10px] font-bold px-2.5 py-1 rounded-full border ${trainingPlan.analysis.usedHistory ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-amber-50 text-amber-700 border-amber-200'}`}>
                        {trainingPlan.analysis.usedHistory
                          ? trainingPlan.analysis.selectionMode === 'selected'
                            ? t('coach.selectionBadge', { count: trainingPlan.analysis.runsAnalyzed, total: trainingPlan.analysis.totalAvailableRuns || trainingPlan.analysis.runsAnalyzed })
                            : t('coach.allBadge', { count: trainingPlan.analysis.runsAnalyzed })
                          : t('coach.estimatedBiometrics')}
                      </span>
                    )}
                  </div>
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="text-base font-extrabold text-slate-900 min-w-0">{trainingPlan.title}</h3>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={handleArchiveCurrentPlan}
                        className="bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-200 px-2.5 py-1 rounded-xl text-[10px] font-bold inline-flex items-center gap-1 transition-colors cursor-pointer"
                        title="Arquivar planilha atual"
                      >
                        <Archive className="w-3 h-3" />
                        <span>Arquivar</span>
                      </button>
                      {sortedRuns.length > 0 && (
                        <button
                          type="button"
                          onClick={() => handleOpenCoachWithSelection(true)}
                          className="bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 px-2.5 py-1 rounded-xl text-[10px] font-bold inline-flex items-center gap-1 transition-colors cursor-pointer"
                          title={t('coach.newWithSelectionTitle')}
                        >
                          <ListChecks className="w-3 h-3" />
                          <span>{t('coach.newWithSelection')}</span>
                        </button>
                      )}
                    </div>
                  </div>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    {trainingPlan.summary}
                  </p>
                  {trainingPlan.analysis?.detectedGoal && (
                    <div className="text-[11px] font-bold text-blue-700 bg-blue-50/70 border border-blue-100 rounded-xl px-3 py-1.5 flex items-center space-x-1.5">
                      <Target className="w-3.5 h-3.5 shrink-0" />
                      <span>{t('coach.goalRead')}: {trainingPlan.analysis.detectedGoal}</span>
                    </div>
                  )}
                  {trainingPlan.analysis && (
                    <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-100 text-[11px]">
                      <div className="bg-slate-50 rounded-xl p-2.5 border border-slate-100">
                        <span className="text-slate-400 block">{t('coach.goalPace')}</span>
                        <strong className="text-blue-600">{trainingPlan.analysis.goalPaceFormatted || t('coach.general')}</strong>
                      </div>
                      <div className="bg-slate-50 rounded-xl p-2.5 border border-slate-100">
                        <span className="text-slate-400 block">Pace do Diário</span>
                        <strong className="text-slate-800">{trainingPlan.analysis.avgPaceFormatted}</strong>
                      </div>
                      <div className="bg-slate-50 rounded-xl p-2.5 border border-slate-100">
                        <span className="text-slate-400 block">Volume semanal</span>
                        <strong className="text-slate-800">
                          {trainingPlan.analysis.usedHistory
                            ? `${trainingPlan.analysis.weeklyVolumeCurrent.toFixed(1).replace('.', ',')} → ${trainingPlan.analysis.weeklyVolumeTarget.toFixed(1).replace('.', ',')} km`
                            : `Alvo ${trainingPlan.analysis.weeklyVolumeTarget.toFixed(1).replace('.', ',')} km`}
                        </strong>
                      </div>
                      <div className="bg-slate-50 rounded-xl p-2.5 border border-slate-100">
                        <span className="text-slate-400 block">IMC / Carga</span>
                        <strong className="text-slate-800">{trainingPlan.analysis.bmi.toFixed(1).replace('.', ',')} · {trainingPlan.analysis.loadFactorPercent}%</strong>
                      </div>
                    </div>
                  )}
                  {trainingPlan.analysis?.hrZones && trainingPlan.analysis.hrZones.length > 0 && (
                    <div className="pt-2.5 border-t border-slate-100 space-y-2">
                      <div className="flex items-center justify-between text-[10px]">
                        <span className="font-bold uppercase tracking-wider text-rose-600 inline-flex items-center gap-1">
                          <Heart className="w-3 h-3" />
                          Zonas Cardíacas (FC máx. {trainingPlan.analysis.maxHr} bpm)
                        </span>
                        <span className="font-semibold text-slate-400">
                          {trainingPlan.analysis.hrSource === 'observed'
                            ? `Refinada (${trainingPlan.analysis.hrRunsCount} ${trainingPlan.analysis.hrRunsCount === 1 ? 'treino' : 'treinos'})`
                            : 'Estimada (Tanaka)'}
                        </span>
                      </div>
                      <div className="grid grid-cols-5 gap-1 text-center text-[10px]">
                        {trainingPlan.analysis.hrZones.map((z, idx) => {
                          const colors = [
                            'bg-slate-100 text-slate-700 border-slate-200',
                            'bg-emerald-50 text-emerald-700 border-emerald-200',
                            'bg-blue-50 text-blue-700 border-blue-200',
                            'bg-amber-50 text-amber-800 border-amber-200',
                            'bg-rose-50 text-rose-700 border-rose-200',
                          ];
                          return (
                            <div key={z.zone} className={`rounded-xl px-1 py-1.5 border ${colors[idx] || colors[0]}`}>
                              <span className="font-black block">{z.zone}</span>
                              <span className="text-[9px] font-bold block leading-tight">{z.minBpm}–{z.maxBpm}</span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                  {trainingPlan.analysis?.paceZones && trainingPlan.analysis.paceZones.length > 0 && (
                    <div className="pt-2.5 border-t border-slate-100 space-y-2">
                      <div className="flex items-center justify-between text-[10px]">
                        <span className="font-bold uppercase tracking-wider text-blue-600 inline-flex items-center gap-1">
                          <Zap className="w-3 h-3" />
                          Zonas de Ritmo (min/km)
                        </span>
                        <span className="font-semibold text-slate-400">
                          Base {trainingPlan.analysis.trainingBasePaceFormatted || trainingPlan.analysis.avgPaceFormatted}
                        </span>
                      </div>
                      <div className="grid grid-cols-4 gap-1 text-center text-[10px]">
                        {trainingPlan.analysis.paceZones.map((pz, idx) => {
                          const colors = [
                            'bg-emerald-50 text-emerald-700 border-emerald-200',
                            'bg-blue-50 text-blue-700 border-blue-200',
                            'bg-amber-50 text-amber-800 border-amber-200',
                            'bg-rose-50 text-rose-700 border-rose-200',
                          ];
                          return (
                            <div key={pz.zone} className={`rounded-xl px-1 py-1.5 border ${colors[idx] || colors[0]}`}>
                              <span className="font-black block leading-tight">{pz.zone}</span>
                              <span className="text-[9px] font-semibold block text-slate-500 truncate">{pz.label}</span>
                              <span className="text-[9px] font-bold block leading-tight mt-0.5">{pz.rangeFormatted}</span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>

                <div className="space-y-3">
                  {/* Plan Progress & Sync Legend */}
                  {planSync && (
                    <div className="bg-white rounded-3xl p-4 border border-slate-200/80 shadow-sm space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-extrabold text-slate-900">
                          Progresso da Planilha
                        </span>
                        <span className="text-xs font-black text-emerald-600">
                          {planSync.completedCount}/{planSync.activeTotal} ({planSync.progressPct}%)
                        </span>
                      </div>
                      <div className="w-full bg-slate-100 h-2.5 rounded-full overflow-hidden p-0.5">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-teal-500 transition-all duration-500"
                          style={{ width: `${planSync.progressPct}%` }}
                        />
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-1 text-[10px] text-slate-500">
                        <span>
                          Corridas sincronizam automaticamente; treinos extras aparecem abaixo
                        </span>
                        <div className="flex flex-wrap items-center gap-2 font-bold">
                          {planSync.totalDoneKm > 0 && (
                            <span className="text-slate-700">
                              Total: {formatDistance(planSync.totalDoneKm)}
                            </span>
                          )}
                          {planSync.extraRuns.length > 0 && (
                            <span className="text-sky-700">
                              +{planSync.extraRuns.length} {planSync.extraRuns.length === 1 ? 'extra' : 'extras'} ({formatDistance(planSync.extraKm)})
                            </span>
                          )}
                          {planSync.overdueCount > 0 && (
                            <span className="text-amber-700">
                              {planSync.overdueCount} em atraso
                            </span>
                          )}
                          {planSync.skippedCount > 0 && (
                            <span className="text-slate-400">
                              {planSync.skippedCount} {planSync.skippedCount === 1 ? 'pulado' : 'pulados'}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  )}

                  {planSync && planSync.overdueCount > 0 && (
                    <div className="bg-amber-50 border border-amber-200 rounded-2xl p-3 flex items-start space-x-2.5 text-xs text-amber-900">
                      <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                      <p className="leading-snug">
                        Você tem <strong>{planSync.overdueCount}</strong>{' '}
                        {planSync.overdueCount === 1 ? 'treino não registrado' : 'treinos não registrados'} na planilha.
                        Registre a corrida, marque como concluído manualmente ou use <strong>Pular</strong> se for descansar.
                      </p>
                    </div>
                  )}

                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400 px-1">
                    Treinos Prescritos ({trainingPlan.workouts?.length || 0})
                  </h4>

                  {(planSync?.items || []).map(item => {
                    const w = item.workout;
                    const badge = TYPE_COLORS[w.type] || TYPE_COLORS['Treino'];
                    const isDone = item.status === 'completed';
                    const isSkipped = item.status === 'skipped';
                    const isOverdue = item.status === 'overdue';
                    const isToday = item.status === 'today';

                    const cardClass = isDone
                      ? 'bg-emerald-50/40 border-emerald-200'
                      : isOverdue
                        ? 'bg-amber-50/40 border-amber-300'
                        : isToday
                          ? 'bg-blue-50/30 border-blue-300'
                          : isSkipped
                            ? 'bg-slate-50 border-slate-200 opacity-75'
                            : 'bg-white border-slate-200/80';

                    const matchDateBr = item.matchedRun
                      ? (() => {
                          const p = item.matchedRun.date.split('-');
                          return p.length === 3 ? `${p[2]}/${p[1]}` : item.matchedRun.date;
                        })()
                      : null;

                    return (
                      <div key={item.workoutId} className={`rounded-3xl p-4 border shadow-sm space-y-2.5 transition-all ${cardClass}`}>
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-xs font-bold text-slate-700 bg-white/90 border border-slate-200 px-2.5 py-1 rounded-xl">
                              {w.day}{item.scheduledDateBr ? ` · ${item.scheduledDateBr}` : ''}
                            </span>
                            <span className={`text-[10px] font-extrabold px-2.5 py-0.5 rounded-full border ${badge.bg} ${badge.text} ${badge.border}`}>
                              {w.type}
                            </span>
                            {isDone && (
                              <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-200 inline-flex items-center space-x-1">
                                <CheckCircle2 className="w-3 h-3" />
                                <span>Concluída</span>
                              </span>
                            )}
                            {isOverdue && (
                              <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-200 inline-flex items-center space-x-1">
                                <AlertTriangle className="w-3 h-3" />
                                <span>Em atraso</span>
                              </span>
                            )}
                            {isToday && (
                              <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-blue-100 text-blue-800 border border-blue-200">
                                Hoje
                              </span>
                            )}
                            {isSkipped && (
                              <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-slate-200 text-slate-600 border border-slate-300">
                                Pulada (Opcional)
                              </span>
                            )}
                          </div>
                          <div className={`text-sm font-extrabold shrink-0 ${isSkipped ? 'text-slate-400 line-through' : 'text-slate-900'}`}>
                            {formatDistance(w.distance)}
                          </div>
                        </div>

                        <p className={`text-xs leading-relaxed ${isSkipped ? 'text-slate-400' : 'text-slate-600'}`}>
                          {w.description}
                        </p>

                        {isDone && (
                          <div className={`text-[11px] font-semibold rounded-xl px-2.5 py-1.5 flex items-center justify-between gap-2 border ${item.doneOnDifferentDay ? 'text-sky-900 bg-sky-50/90 border-sky-200' : 'text-emerald-800 bg-emerald-100/70 border-emerald-200'}`}>
                            <span>
                              {item.matchedRun
                                ? item.doneOnDifferentDay
                                  ? `Realizada em outro dia · ${matchDateBr}: ${formatDistance(item.matchedRun.distance)} (${formatPaceInput(item.matchedRun.paceSeconds)}/km)`
                                  : `${item.completionSource === 'linked' ? 'Vinculada' : 'Sincronizada'}: ${formatDistance(item.matchedRun.distance)} em ${matchDateBr} (${formatPaceInput(item.matchedRun.paceSeconds)}/km)`
                                : 'Marcada manualmente como concluída'}
                            </span>
                            {item.matchedRun && (
                              <button
                                type="button"
                                onClick={() => setSplitsRun(item.matchedRun)}
                                className="text-[10px] font-bold underline underline-offset-2 shrink-0 opacity-80 hover:opacity-100"
                              >
                                Detalhes
                              </button>
                            )}
                          </div>
                        )}

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200/70 text-xs">
                          <span className="text-slate-500 font-medium">
                            Pace alvo: <strong className="text-blue-600 font-bold">{w.targetPace || '-'}</strong>
                          </span>

                          <div className="flex flex-wrap items-center gap-1.5">
                            {isSkipped ? (
                              <button
                                type="button"
                                onClick={() => handleToggleWorkoutSkip(item)}
                                className="bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 px-2.5 py-1.5 rounded-xl text-[11px] font-bold transition-all inline-flex items-center space-x-1"
                              >
                                <RotateCcw className="w-3 h-3" />
                                <span>Reativar</span>
                              </button>
                            ) : isDone ? (
                              <button
                                type="button"
                                onClick={() => handleToggleWorkoutComplete(item)}
                                className="bg-white hover:bg-slate-100 text-slate-600 border border-slate-200 px-2.5 py-1.5 rounded-xl text-[11px] font-bold transition-all inline-flex items-center space-x-1"
                                title="Desmarcar conclusão"
                              >
                                <RotateCcw className="w-3 h-3" />
                                <span>Desmarcar</span>
                              </button>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  onClick={() => handleToggleWorkoutComplete(item)}
                                  className="bg-emerald-50 hover:bg-emerald-600 hover:text-white text-emerald-700 border border-emerald-200 px-2.5 py-1.5 rounded-xl text-[11px] font-bold transition-all inline-flex items-center space-x-1"
                                  title="Marcar como concluída manualmente (opcional)"
                                >
                                  <Check className="w-3.5 h-3.5" />
                                  <span>Concluir</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleToggleWorkoutSkip(item)}
                                  className="bg-white hover:bg-slate-100 text-slate-500 border border-slate-200 px-2 py-1.5 rounded-xl text-[11px] font-bold transition-all inline-flex items-center space-x-1"
                                  title="Pular treino (remove o alerta)"
                                >
                                  <SkipForward className="w-3 h-3" />
                                  <span>Pular</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    openAddModal({
                                      distance: w.distance,
                                      type: w.type,
                                      targetPace: w.targetPace,
                                      notes: `${w.day}: ${w.description}`,
                                      planWorkoutId: item.workoutId,
                                      scheduledDate: item.scheduledDate || undefined,
                                    })
                                  }
                                  className="bg-blue-600 hover:bg-blue-700 text-white px-2.5 py-1.5 rounded-xl text-[11px] font-bold transition-all inline-flex items-center space-x-1 shadow-xs"
                                >
                                  <Plus className="w-3.5 h-3.5" />
                                  <span>Registrar</span>
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}

                  {/* Extra / Unplanned Runs recorded during the plan period */}
                  {planSync && planSync.extraRuns.length > 0 && (() => {
                    const linkableWorkouts = planSync.items.filter(
                      i => i.status !== 'completed' || !i.matchedRun
                    );
                    return (
                      <div className="pt-3 space-y-2.5">
                        <div className="flex items-center justify-between px-1">
                          <h4 className="text-xs font-bold uppercase tracking-wider text-sky-700">
                            Treinos Extras / Fora da Planilha ({planSync.extraRuns.length})
                          </h4>
                          <span className="text-[11px] font-extrabold text-sky-700">
                            {formatDistance(planSync.extraKm)}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500 px-1 leading-snug">
                          Corridas feitas em outro dia ou fora da programação aparecem aqui automaticamente. Se uma delas substituiu um treino da planilha, vincule abaixo.
                        </p>

                        {planSync.extraRuns.map(extra => {
                          const r = extra.run;
                          const badge = TYPE_COLORS[r.type] || TYPE_COLORS['Treino'];
                          return (
                            <div
                              key={r.id}
                              className="rounded-3xl p-4 border border-sky-200/90 bg-sky-50/40 shadow-sm space-y-2.5"
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="text-xs font-bold text-slate-700 bg-white/90 border border-slate-200 px-2.5 py-1 rounded-xl">
                                    {extra.weekdayShort} · {extra.dateBr}
                                  </span>
                                  <span className={`text-[10px] font-extrabold px-2.5 py-0.5 rounded-full border ${badge.bg} ${badge.text} ${badge.border}`}>
                                    {r.type}
                                  </span>
                                  <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-sky-100 text-sky-800 border border-sky-200">
                                    Extra
                                  </span>
                                </div>
                                <div className="text-sm font-extrabold text-slate-900 shrink-0">
                                  {formatDistance(r.distance)}
                                </div>
                              </div>

                              <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600 font-semibold">
                                <span>Tempo: <strong className="text-slate-900">{formatTime(r.timeSeconds)}</strong></span>
                                <span>Pace: <strong className="text-blue-600">{formatPaceInput(r.paceSeconds)}/km</strong></span>
                                {r.elevationGain ? (
                                  <span>D+: <strong className="text-slate-900">{r.elevationGain}m</strong></span>
                                ) : null}
                                {r.avgHr ? (
                                  <span>FC: <strong className="text-rose-600">{r.avgHr} bpm</strong></span>
                                ) : null}
                              </div>

                              {r.notes && (
                                <p className="text-xs text-slate-600 leading-relaxed line-clamp-2">
                                  {r.notes}
                                </p>
                              )}

                              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-sky-200/60">
                                {linkableWorkouts.length > 0 ? (
                                  <div className="flex items-center gap-1.5 flex-1 min-w-[200px]">
                                    <Link2 className="w-3.5 h-3.5 text-sky-600 shrink-0" />
                                    <select
                                      aria-label="Vincular treino extra a um treino da planilha"
                                      defaultValue=""
                                      onChange={e => {
                                        if (e.target.value) {
                                          handleLinkExtraRun(r.id, e.target.value);
                                        }
                                      }}
                                      className="flex-1 bg-white border border-sky-200 rounded-xl px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-sky-500/30"
                                    >
                                      <option value="">Vincular a treino da planilha...</option>
                                      {linkableWorkouts.map(target => {
                                        const tag =
                                          target.status === 'overdue'
                                            ? ' (Em atraso)'
                                            : target.status === 'today'
                                              ? ' (Hoje)'
                                              : target.status === 'skipped'
                                                ? ' (Pulada)'
                                                : target.status === 'completed'
                                                  ? ' (Manual)'
                                                  : '';
                                        return (
                                          <option key={target.workoutId} value={target.workoutId}>
                                            {target.workout.day} · {formatDistance(target.workout.distance)} ({target.workout.type}){tag}
                                          </option>
                                        );
                                      })}
                                    </select>
                                  </div>
                                ) : (
                                  <span className="text-[11px] text-slate-500 font-medium">
                                    Todos os treinos planejados já têm corrida vinculada
                                  </span>
                                )}

                                <button
                                  type="button"
                                  onClick={() => setSplitsRun(r)}
                                  className="bg-white hover:bg-sky-100/70 text-sky-700 border border-sky-200 px-2.5 py-1.5 rounded-xl text-[11px] font-bold transition-all inline-flex items-center space-x-1 shrink-0"
                                >
                                  <ListOrdered className="w-3.5 h-3.5" />
                                  <span>Detalhes</span>
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    );
                  })()}
                </div>
              </div>
            )}

            <ArchivedPlansSection
              archivedPlans={archivedPlans}
              hasActivePlan={Boolean(trainingPlan)}
              onRestore={handleRestoreArchivedPlan}
              onDelete={handleDeleteArchivedPlan}
            />
          </div>
        )}
      </main>

      {/* Fixed Developer Footer */}
      <footer className="fixed bottom-0 inset-x-0 z-20 bg-slate-900/95 backdrop-blur-md text-slate-200 border-t border-slate-800/90 shadow-[0_-4px_16px_rgba(15,23,42,0.12)]">
        <div className="max-w-md mx-auto px-4 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] flex items-center justify-between gap-2 text-[10px] font-semibold tracking-wide">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="w-1.5 h-1.5 rounded-full bg-blue-400 shrink-0" aria-hidden="true" />
            <span className="text-white font-extrabold tracking-wider">NunesWebApp</span>
            <span className="text-slate-400" aria-hidden="true">·</span>
            <span className="text-slate-300 truncate">{t('app.developer')}</span>
          </div>
          <button
            type="button"
            onClick={() => setIsPrivacyModalOpen(true)}
            className="text-slate-300 hover:text-white underline decoration-slate-500/70 underline-offset-2 transition-colors shrink-0 cursor-pointer"
            title="Política de Privacidade"
          >
            Privacidade
          </button>
        </div>
      </footer>

      {/* Floating bar when selecting runs in History tab for AI plan */}
      {activeTab === 'dashboard' && historySelectionMode && (
        <div className="fixed bottom-12 left-4 right-4 z-40 max-w-md mx-auto">
          <div className="bg-slate-900 text-white rounded-2xl p-3 shadow-2xl border border-slate-700 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-xs font-extrabold leading-tight">
                {validSelectedCount} {validSelectedCount === 1 ? 'corrida marcada' : 'corridas marcadas'}
              </div>
              <div className="text-[10px] text-slate-300 font-medium">
                {selectedPlanKm.toFixed(1).replace('.', ',')} km
                {' · '}
                <button
                  type="button"
                  onClick={() => {
                    const filteredIds = filteredRuns.map(r => r.id);
                    const allFilteredSelected = filteredIds.length > 0 && filteredIds.every(id => selectedPlanRunIds.includes(id));
                    if (allFilteredSelected) {
                      setSelectedPlanRunIds(prev => prev.filter(id => !filteredIds.includes(id)));
                    } else {
                      setSelectedPlanRunIds(prev => Array.from(new Set([...prev, ...filteredIds])));
                    }
                  }}
                  className="underline text-blue-300 hover:text-blue-200 font-bold"
                >
                  {filteredRuns.length > 0 && filteredRuns.every(r => selectedPlanRunIds.includes(r.id))
                    ? 'Desmarcar filtradas'
                    : 'Marcar filtradas'}
                </button>
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {validSelectedCount > 0 && (
                <button
                  type="button"
                  onClick={clearPlanRunSelection}
                  className="px-2.5 py-2 rounded-xl text-[11px] font-bold text-slate-300 hover:text-white hover:bg-slate-800 transition-colors"
                >
                  Limpar
                </button>
              )}
              <button
                type="button"
                disabled={validSelectedCount === 0}
                onClick={() => handleOpenCoachWithSelection(true)}
                className="bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white px-3.5 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 shadow-sm transition-all"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>{t('coach.generateShort')}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Tutorial / Help Modal */}
      {isTutorialOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-md rounded-3xl border border-slate-200 shadow-2xl p-6 space-y-4 animate-in fade-in max-h-[85vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <div className="flex items-center space-x-2">
                <BookOpen className="w-5 h-5 text-blue-600" />
                <h2 className="text-base font-extrabold text-slate-900">{t('tutorial.title')}</h2>
              </div>
              <button
                onClick={() => setIsTutorialOpen(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-xl transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3 text-xs text-slate-600 leading-relaxed">
              <div className="space-y-1 bg-blue-50/60 p-3.5 rounded-2xl border border-blue-100">
                <h3 className="font-bold text-slate-900 text-sm flex items-center space-x-1.5">
                  <span className="w-5 h-5 rounded-full bg-blue-600 text-white flex items-center justify-center text-xs">1</span>
                  <span>Registrar Corridas, Tiros e Fotos</span>
                </h3>
                <p>Toque em <strong>"Nova Corrida"</strong>. Em horário, tempo e pace, digite apenas <strong>números</strong> — os dois pontos entram automaticamente (ex.: <code>0530</code> → <code>05:30</code>, <code>2530</code> → <code>25:30</code>, <code>11500</code> → <code>1:15:00</code> e <code>506</code> → <code>5:06</code>). No modo <strong>Tiros/Voltas</strong>, inclua aquecimento, cada volta e desaceleração para gerar pace médio e máximo. Você também pode registrar elevação (D+), FC, temperatura, clima, tênis e até <strong>12 fotos</strong> por treino (com visualização em tela cheia e download).</p>
              </div>

              <div className="space-y-1 bg-amber-50/60 p-3.5 rounded-2xl border border-amber-100">
                <h3 className="font-bold text-slate-900 text-sm flex items-center space-x-1.5">
                  <span className="w-5 h-5 rounded-full bg-amber-500 text-white flex items-center justify-center text-xs">2</span>
                  <span>Treinador IA (Biometria + Histórico + Seleção)</span>
                </h3>
                <p>Na aba <strong>Treinador IA</strong>, informe biometria, nível, dias e meta para gerar planilhas semanais ou mensais usando <strong>todas as suas corridas</strong> (ritmo com peso por recência, volume, FC e zonas Z1–Z5, altimetria D+, tiros/voltas e clima). Quer gerar outra planilha só com parte dos treinos? Use o botão <strong>Selecionar</strong> (com atalhos <em>Últimas 4 sem.</em> e <em>Tiros/Provas/Longão</em>), <strong>Selecionar p/ IA</strong> no histórico ou <strong>Nova c/ seleção</strong> no cartão da planilha.</p>
              </div>

              <div className="space-y-1 bg-sky-50/70 p-3.5 rounded-2xl border border-sky-200/80">
                <h3 className="font-bold text-slate-900 text-sm flex items-center space-x-1.5">
                  <span className="w-5 h-5 rounded-full bg-sky-600 text-white flex items-center justify-center text-xs">3</span>
                  <span>Sincronização da Planilha e Treinos Extras</span>
                </h3>
                <p>Corridas cadastradas <strong>sincronizam automaticamente</strong> com a planilha (marcando como <em>Concluída</em>, ou <em>Realizada em outro dia</em> quando fora da data prevista). Atividades sem registro geram alerta no painel e contador na aba; concluir ou <strong>Pular</strong> é sempre opcional. Treinos não planejados aparecem dentro da planilha como <strong>Treinos Extras</strong>, somam no volume total e podem ser vinculados em 1 toque a qualquer treino pendente, em atraso, pulado ou manual.</p>
              </div>

              <div className="space-y-1 bg-emerald-50/60 p-3.5 rounded-2xl border border-emerald-100">
                <h3 className="font-bold text-slate-900 text-sm flex items-center space-x-1.5">
                  <span className="w-5 h-5 rounded-full bg-emerald-600 text-white flex items-center justify-center text-xs">4</span>
                  <span>Metas, Status de Carga e Gráficos</span>
                </h3>
                <p>No <strong>Meu Diário</strong>, use <strong>Ajustar Metas</strong> para definir a meta <strong>Semanal</strong> e <strong>Mensal</strong>. Acompanhe os gráficos de <strong>Volume Semanal</strong> e <strong>Evolução de Pace</strong> (8 semanas), além do indicador de <strong>Status de Carga (7 vs 28 dias)</strong> para monitorar <em>Recuperação</em>, <em>Treino Produtivo</em> ou <em>Sobrecarga</em>.</p>
              </div>

              <div className="space-y-1 bg-indigo-50/60 p-3.5 rounded-2xl border border-indigo-100">
                <h3 className="font-bold text-slate-900 text-sm flex items-center space-x-1.5">
                  <span className="w-5 h-5 rounded-full bg-indigo-600 text-white flex items-center justify-center text-xs">5</span>
                  <span>Parciais (Splits), GAP, Busca e Filtros</span>
                </h3>
                <p>Toque em <strong>Detalhes / Splits</strong> em qualquer corrida (no histórico ou na planilha) para ver as <strong>parciais km a km</strong>, o <strong>GAP</strong> (Pace Ajustado à Inclinação) e as fotos do treino. Use a busca textual, filtros por tipo, tênis e intervalo de datas, e ordenação por data, distância, pace ou altimetria.</p>
              </div>

              <div className="space-y-1 bg-purple-50/60 p-3.5 rounded-2xl border border-purple-100">
                <h3 className="font-bold text-slate-900 text-sm flex items-center space-x-1.5">
                  <span className="w-5 h-5 rounded-full bg-purple-600 text-white flex items-center justify-center text-xs">6</span>
                  <span>Preditor, Tênis, Medalhas e Card Social</span>
                </h3>
                <p>Acesse nos atalhos o <strong>Preditor de Provas</strong> (fórmula de Riegel para 5k, 10k, 21,1k e 42,2k), o <strong>Controle de Tênis</strong> (tênis padrão e barra de desgaste verde/amarela/vermelha) e as <strong>Conquistas</strong>. Em cada corrida, toque em compartilhar para criar e baixar um <strong>Card Social (PNG)</strong> em formato Stories (9:16) ou quadrado (1:1).</p>
              </div>

              <div className="space-y-1 bg-orange-50/60 p-3.5 rounded-2xl border border-orange-100">
                <h3 className="font-bold text-slate-900 text-sm flex items-center space-x-1.5">
                  <span className="w-5 h-5 rounded-full bg-[#FC5200] text-white flex items-center justify-center text-xs">7</span>
                  <span>Importar do Strava e Backup Completo</span>
                </h3>
                <p>Toque em <strong>Conectar com o Strava</strong> para sincronizar suas corridas automaticamente (com selo <em>Desenvolvido por Strava</em> e link <em>Ver no Strava</em> em cada treino), ou envie arquivos <strong>.fit / .tcx</strong> (Garmin Connect ou relógio via USB) e <strong>.gpx / activities.csv</strong> (Strava). Use <strong>Exportar Backup (.json)</strong> para salvar uma cópia de segurança com corridas, metas, perfil, planilha (com vínculos), tênis, conquistas e, se desejar, as <strong>fotos dos treinos</strong>.</p>
              </div>

              <div className="space-y-1 bg-slate-100/80 p-3.5 rounded-2xl border border-slate-200">
                <h3 className="font-bold text-slate-900 text-sm flex items-center space-x-1.5">
                  <span className="w-5 h-5 rounded-full bg-slate-700 text-white flex items-center justify-center text-xs">8</span>
                  <span>Instalar no Celular (PWA) e Uso Offline</span>
                </h3>
                <p>Abra o app no navegador do celular (Safari ou Chrome), toque no menu e escolha <strong>"Adicionar à Tela de Início"</strong> para usar offline com seus dados e fotos salvos localmente no aparelho.</p>
              </div>
            </div>

            <button
              onClick={() => setIsTutorialOpen(false)}
              className="w-full bg-blue-600 hover:bg-blue-700 text-white py-3 rounded-2xl font-bold text-xs shadow-md shadow-blue-600/20 transition-all"
            >
              {t('tutorial.gotIt')}
            </button>
          </div>
        </div>
      )}

      {/* Modal: Add/Edit Run */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white w-full max-w-md rounded-t-3xl sm:rounded-3xl border border-slate-200 shadow-2xl p-6 space-y-4 animate-in fade-in slide-in-from-bottom-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-extrabold text-slate-900">
                {editingId ? t('modals.editRun') : t('modals.newRun')}
              </h2>
              <button
                onClick={() => setIsModalOpen(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-xl transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {formError && (
              <div className="bg-rose-50 border border-rose-200 text-rose-700 px-3.5 py-2.5 rounded-2xl text-xs flex items-center space-x-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{formError}</span>
              </div>
            )}

            <form onSubmit={handleSaveRun} className="space-y-3.5">
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Data da Corrida</label>
                  <input
                    type="date"
                    value={formDate}
                    onChange={e => setFormDate(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-slate-900 text-sm font-semibold focus:outline-none focus:border-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Horário (Opcional)</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={5}
                    placeholder="Ex: 0530"
                    value={formStartTime}
                    onChange={e => setFormStartTime(maskClockTimeInput(e.target.value))}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-slate-900 text-sm font-semibold focus:outline-none focus:border-blue-500"
                  />
                  <span className="text-[10px] text-slate-400 mt-0.5 block">Só números (0530 → 05:30)</span>
                </div>
              </div>

              {/* Lap Mode Toggle & Builder */}
              <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3.5 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center space-x-2">
                    <Footprints className="w-4 h-4 text-blue-600" />
                    <span className="text-xs font-bold text-slate-800">Modo de Treino por Tiros / Voltas</span>
                  </div>
                  <label className="relative inline-flex items-center cursor-pointer">
                    <input
                      type="checkbox"
                      checked={isLapMode}
                      onChange={e => {
                        const val = e.target.checked;
                        setIsLapMode(val);
                        if (val && formType === 'Treino') setFormType('Intervalado');
                      }}
                      className="sr-only peer"
                    />
                    <div className="w-9 h-5 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-blue-600"></div>
                  </label>
                </div>

                {isLapMode && (
                  <div className="space-y-3 pt-1 border-t border-slate-200">
                    {/* Warmup Section */}
                    <div className="bg-white p-2.5 rounded-xl border border-slate-200 space-y-1.5">
                      <div className="flex items-center justify-between text-[11px] font-bold text-slate-700">
                        <span>Aquecimento (Opcional)</span>
                        <span className="text-slate-400 font-normal text-[10px]">Trote/Caminhada inicial</span>
                      </div>
                      <div className="flex items-center space-x-2">
                        <div className="flex-1 flex items-center space-x-1.5">
                          <input
                            type="text"
                            inputMode="decimal"
                            placeholder="Ex: 1000"
                            value={formWarmupDist}
                            onChange={e => setFormWarmupDist(e.target.value)}
                            className="w-16 bg-slate-50 border border-slate-200 rounded-lg px-2 py-1 text-slate-900 text-xs font-semibold focus:outline-none focus:border-blue-500 text-center"
                          />
                          <select
                            value={formWarmupUnit}
                            onChange={e => setFormWarmupUnit(e.target.value as 'm' | 'km')}
                            className="bg-slate-50 border border-slate-200 rounded-lg px-1 py-1 text-slate-800 text-xs font-semibold focus:outline-none focus:border-blue-500"
                          >
                            <option value="m">m</option>
                            <option value="km">km</option>
                          </select>
                        </div>
                        <div className="w-24">
                          <input
                            type="text"
                            inputMode="numeric"
                            maxLength={8}
                            placeholder="Ex: 600"
                            value={formWarmupTime}
                            onChange={e => setFormWarmupTime(maskDurationInput(e.target.value))}
                            className="w-full bg-slate-50 border border-slate-200 rounded-lg px-2 py-1 text-slate-900 text-xs font-semibold focus:outline-none focus:border-blue-500 text-center"
                          />
                        </div>
                        <div className="w-20 text-right text-[11px] font-bold text-slate-500">
                          {parseTimeToSeconds(formWarmupTime) > 0 ? `${formatPaceInput(parseTimeToSeconds(formWarmupTime) / (formWarmupUnit === 'm' ? (parseFloat(formWarmupDist.replace(',', '.')) || 0) / 1000 : (parseFloat(formWarmupDist.replace(',', '.')) || 0)))}/km` : '-'}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center justify-between text-[11px] text-slate-500 font-medium pt-1">
                      <span>Insira cada tiro ou volta:</span>
                      <div className="flex space-x-1">
                        <button
                          type="button"
                          onClick={() => {
                            setFormLaps([
                              { id: '1', distanceInput: '400', unit: 'm', timeInput: '' },
                              { id: '2', distanceInput: '400', unit: 'm', timeInput: '' },
                              { id: '3', distanceInput: '400', unit: 'm', timeInput: '' },
                              { id: '4', distanceInput: '400', unit: 'm', timeInput: '' },
                            ]);
                          }}
                          className="text-[10px] text-blue-600 font-bold hover:underline px-1.5 py-0.5 bg-blue-50 rounded"
                        >
                          4x 400m
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setFormLaps([
                              { id: '1', distanceInput: '1', unit: 'km', timeInput: '' },
                              { id: '2', distanceInput: '1', unit: 'km', timeInput: '' },
                              { id: '3', distanceInput: '1', unit: 'km', timeInput: '' },
                              { id: '4', distanceInput: '1', unit: 'km', timeInput: '' },
                              { id: '5', distanceInput: '1', unit: 'km', timeInput: '' },
                            ]);
                          }}
                          className="text-[10px] text-blue-600 font-bold hover:underline px-1.5 py-0.5 bg-blue-50 rounded"
                        >
                          5x 1km
                        </button>
                      </div>
                    </div>

                    <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                      {formLaps.map((lap, idx) => {
                        const distVal = parseFloat(lap.distanceInput.replace(',', '.')) || 0;
                        const distKm = lap.unit === 'm' ? distVal / 1000 : distVal;
                        const tSec = parseTimeToSeconds(lap.timeInput);
                        const pace = distKm > 0 && tSec > 0 ? tSec / distKm : 0;

                        return (
                          <div key={lap.id} className="flex items-center space-x-2 bg-white p-2 rounded-xl border border-slate-200">
                            <span className="text-[10px] font-extrabold text-slate-400 w-5 text-center">#{idx + 1}</span>
                            <div className="flex-1 flex items-center space-x-1.5">
                              <input
                                type="text"
                                inputMode="decimal"
                                placeholder={lap.unit === 'm' ? 'Ex: 400' : 'Ex: 1'}
                                value={lap.distanceInput}
                                onChange={e => {
                                  const next = [...formLaps];
                                  next[idx].distanceInput = e.target.value;
                                  setFormLaps(next);
                                }}
                                className="w-16 bg-slate-50 border border-slate-200 rounded-lg px-2 py-1 text-slate-900 text-xs font-semibold focus:outline-none focus:border-blue-500 text-center"
                              />
                              <select
                                value={lap.unit}
                                onChange={e => {
                                  const next = [...formLaps];
                                  next[idx].unit = e.target.value as 'm' | 'km';
                                  setFormLaps(next);
                                }}
                                className="bg-slate-50 border border-slate-200 rounded-lg px-1 py-1 text-slate-800 text-xs font-semibold focus:outline-none focus:border-blue-500"
                              >
                                <option value="m">m</option>
                                <option value="km">km</option>
                              </select>
                            </div>
                            <div className="w-24">
                              <input
                                type="text"
                                inputMode="numeric"
                                maxLength={8}
                                placeholder="Ex: 145"
                                value={lap.timeInput}
                                onChange={e => {
                                  const next = [...formLaps];
                                  next[idx].timeInput = maskDurationInput(e.target.value);
                                  setFormLaps(next);
                                }}
                                className="w-full bg-slate-50 border border-slate-200 rounded-lg px-2 py-1 text-slate-900 text-xs font-semibold focus:outline-none focus:border-blue-500 text-center"
                              />
                            </div>
                            <div className="w-20 text-right text-[11px] font-bold text-emerald-600">
                              {pace > 0 ? `${formatPaceInput(pace)}/km` : '-'}
                            </div>
                            {formLaps.length > 1 && (
                              <button
                                type="button"
                                onClick={() => {
                                  setFormLaps(formLaps.filter(l => l.id !== lap.id));
                                }}
                                className="p-1 text-slate-400 hover:text-rose-600 rounded"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setFormLaps([
                          ...formLaps,
                          { id: Date.now().toString(), distanceInput: '400', unit: 'm', timeInput: '' },
                        ]);
                      }}
                      className="w-full bg-blue-50 hover:bg-blue-100 text-blue-700 font-bold py-2 rounded-xl text-xs flex items-center justify-center space-x-1 transition-colors"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Adicionar Tiro / Volta</span>
                    </button>

                    {/* Cooldown Section */}
                    <div className="bg-white p-2.5 rounded-xl border border-slate-200 space-y-1.5 pt-1">
                      <div className="flex items-center justify-between text-[11px] font-bold text-slate-700">
                        <span>Desaceleração / Soltura (Opcional)</span>
                        <span className="text-slate-400 font-normal text-[10px]">Trote final</span>
                      </div>
                      <div className="flex items-center space-x-2">
                        <div className="flex-1 flex items-center space-x-1.5">
                          <input
                            type="text"
                            inputMode="decimal"
                            placeholder="Ex: 1000"
                            value={formCooldownDist}
                            onChange={e => setFormCooldownDist(e.target.value)}
                            className="w-16 bg-slate-50 border border-slate-200 rounded-lg px-2 py-1 text-slate-900 text-xs font-semibold focus:outline-none focus:border-blue-500 text-center"
                          />
                          <select
                            value={formCooldownUnit}
                            onChange={e => setFormCooldownUnit(e.target.value as 'm' | 'km')}
                            className="bg-slate-50 border border-slate-200 rounded-lg px-1 py-1 text-slate-800 text-xs font-semibold focus:outline-none focus:border-blue-500"
                          >
                            <option value="m">m</option>
                            <option value="km">km</option>
                          </select>
                        </div>
                        <div className="w-24">
                          <input
                            type="text"
                            inputMode="numeric"
                            maxLength={8}
                            placeholder="Ex: 600"
                            value={formCooldownTime}
                            onChange={e => setFormCooldownTime(maskDurationInput(e.target.value))}
                            className="w-full bg-slate-50 border border-slate-200 rounded-lg px-2 py-1 text-slate-900 text-xs font-semibold focus:outline-none focus:border-blue-500 text-center"
                          />
                        </div>
                        <div className="w-20 text-right text-[11px] font-bold text-slate-500">
                          {parseTimeToSeconds(formCooldownTime) > 0 ? `${formatPaceInput(parseTimeToSeconds(formCooldownTime) / (formCooldownUnit === 'm' ? (parseFloat(formCooldownDist.replace(',', '.')) || 0) / 1000 : (parseFloat(formCooldownDist.replace(',', '.')) || 0)))}/km` : '-'}
                        </div>
                      </div>
                    </div>

                    {/* Summary card for laps */}
                    {lapSummary.parsedLaps.length > 0 && (
                      <div className="bg-blue-600 text-white p-3 rounded-xl space-y-1 text-xs">
                        <div className="flex justify-between font-bold">
                          <span>Distância Total: {formatDistance(lapSummary.totalKm)}</span>
                          <span>Tempo Total: {formatTime(lapSummary.totalSec)}</span>
                        </div>
                        <div className="flex justify-between text-blue-100 text-[11px] pt-1 border-t border-blue-500/50">
                          <span>Pace Médio: <strong className="text-white">{formatPace(lapSummary.avgPace)}</strong></span>
                          <span>Pace Máx. (Mais Rápido): <strong className="text-white">{formatPace(lapSummary.fastestPace)}</strong></span>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {!isLapMode && (
                <>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Distância (km)</label>
                    <input
                      type="text"
                      inputMode="decimal"
                      placeholder="Ex: 5,00 ou 10"
                      value={formDistance}
                      onChange={e => handleDistanceChange(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-slate-900 text-sm font-semibold focus:outline-none focus:border-blue-500"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">Tempo Total</label>
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={8}
                        placeholder="Ex: 2530"
                        value={formTime}
                        onChange={e => handleTimeChange(e.target.value)}
                        className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-slate-900 text-sm font-semibold focus:outline-none focus:border-blue-500"
                      />
                      <span className="text-[10px] text-slate-400 mt-0.5 block">Só números (11500 → 1:15:00)</span>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">Pace (min/km)</label>
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={5}
                        placeholder="Ex: 506"
                        value={formPace}
                        onChange={e => handlePaceChange(e.target.value)}
                        className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-slate-900 text-sm font-semibold focus:outline-none focus:border-blue-500"
                      />
                      <span className="text-[10px] text-slate-400 mt-0.5 block">Só números (506 → 5:06)</span>
                    </div>
                  </div>
                </>
              )}

              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label className="block text-xs font-semibold text-slate-600">Tipo de Treino</label>
                  <div className="inline-flex rounded-xl bg-slate-100 p-0.5 border border-slate-200">
                    <button
                      type="button"
                      onClick={() => {
                        if (formType === 'Trail') setFormType('Treino');
                      }}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-extrabold transition-colors cursor-pointer ${
                        formType !== 'Trail'
                          ? 'bg-blue-600 text-white shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      🏃 Run
                    </button>
                    <button
                      type="button"
                      onClick={() => setFormType('Trail')}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-extrabold transition-colors cursor-pointer ${
                        formType === 'Trail'
                          ? 'bg-emerald-600 text-white shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      ⛰️ Trail
                    </button>
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {WORKOUT_TYPES.map(t => {
                    const active = formType === t;
                    return (
                      <button
                        key={t}
                        type="button"
                        onClick={() => setFormType(t)}
                        className={`py-2 px-2.5 rounded-xl text-xs font-bold border transition-all ${
                          active
                            ? t === 'Trail'
                              ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm'
                              : 'bg-blue-600 text-white border-blue-600 shadow-sm'
                            : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        {t}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">FC Média (bpm)</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    placeholder="Ex: 152"
                    value={formAvgHr}
                    onChange={e => setFormAvgHr(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-slate-900 text-sm font-semibold focus:outline-none focus:border-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">FC Máxima (bpm)</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    placeholder="Ex: 178"
                    value={formMaxHr}
                    onChange={e => setFormMaxHr(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-slate-900 text-sm font-semibold focus:outline-none focus:border-blue-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1 truncate">Cadência (spm)</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    placeholder="Ex: 174"
                    value={formAvgCadence}
                    onChange={e => setFormAvgCadence(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-slate-900 text-sm font-semibold focus:outline-none focus:border-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1 truncate">Cad. Máx.</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    placeholder="Ex: 192"
                    value={formMaxCadence}
                    onChange={e => setFormMaxCadence(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-slate-900 text-sm font-semibold focus:outline-none focus:border-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1 truncate">Potência (W)</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    placeholder="Ex: 265"
                    value={formAvgWatts}
                    onChange={e => setFormAvgWatts(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-slate-900 text-sm font-semibold focus:outline-none focus:border-blue-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Elevação D+ (m)</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    placeholder="Ex: 120"
                    value={formElevation}
                    onChange={e => setFormElevation(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-slate-900 text-sm font-semibold focus:outline-none focus:border-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Temperatura (°C)</label>
                  <input
                    type="text"
                    inputMode="decimal"
                    placeholder="Ex: 24"
                    value={formTemperature}
                    onChange={e => setFormTemperature(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-slate-900 text-sm font-semibold focus:outline-none focus:border-blue-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Condição Climática (Opcional)</label>
                <div className="grid grid-cols-3 gap-2">
                  {([
                    { value: 'Sol' as const, icon: Sun, activeClass: 'bg-amber-500 text-white border-amber-500 shadow-sm' },
                    { value: 'Chuva' as const, icon: CloudRain, activeClass: 'bg-sky-500 text-white border-sky-500 shadow-sm' },
                    { value: 'Vento' as const, icon: Wind, activeClass: 'bg-teal-600 text-white border-teal-600 shadow-sm' },
                  ]).map(item => {
                    const Icon = item.icon;
                    const active = formWeather === item.value;
                    return (
                      <button
                        key={item.value}
                        type="button"
                        onClick={() => setFormWeather(active ? '' : item.value)}
                        className={`py-2 px-2.5 rounded-xl text-xs font-bold border transition-all flex items-center justify-center space-x-1.5 ${
                          active
                            ? item.activeClass
                            : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5" />
                        <span>{item.value}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-semibold text-slate-600">Tênis Utilizado (Opcional)</label>
                  <button
                    type="button"
                    onClick={() => setIsShoeModalOpen(true)}
                    className="text-[11px] font-bold text-blue-600 hover:underline"
                  >
                    Gerenciar tênis
                  </button>
                </div>
                <select
                  value={formShoeId}
                  onChange={e => setFormShoeId(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-slate-900 text-sm font-semibold focus:outline-none focus:border-blue-500"
                >
                  <option value="">Nenhum tênis selecionado</option>
                  {shoes.map(s => (
                    <option key={s.id} value={s.id}>
                      {s.nickname ? `${s.brand} ${s.name} (${s.nickname})` : `${s.brand} ${s.name}`}
                      {s.active ? ' ★ Padrão' : ''}
                    </option>
                  ))}
                </select>
              </div>

              {/* Workout Photos (Multiple Upload) */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="block text-xs font-semibold text-slate-600">Fotos do Treino (Opcional)</label>
                  <span className="text-[10px] font-bold text-slate-400">
                    {formPhotos.length}/{MAX_PHOTOS_PER_RUN}
                  </span>
                </div>

                <input
                  ref={photoInputRef}
                  type="file"
                  accept="image/*"
                  multiple
                  onChange={handlePhotoFilesSelected}
                  className="hidden"
                />

                {formPhotos.length > 0 && (
                  <div className="grid grid-cols-4 gap-2">
                    {formPhotos.map((photo, idx) => (
                      <div key={photo.id} className="relative aspect-square rounded-xl overflow-hidden border border-slate-200 bg-slate-100">
                        <button
                          type="button"
                          onClick={() =>
                            setLightboxState({
                              photos: formPhotos,
                              index: idx,
                              title: 'Prévia das fotos do treino',
                              isDraft: true,
                            })
                          }
                          className="w-full h-full block"
                        >
                          <img
                            src={photo.dataUrl}
                            alt={photo.name || `Foto ${idx + 1}`}
                            className="w-full h-full object-cover"
                          />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRemoveFormPhoto(photo.id)}
                          className="absolute top-1 right-1 w-5 h-5 rounded-full bg-slate-900/75 hover:bg-rose-600 text-white flex items-center justify-center transition-colors"
                          title="Remover foto"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                {formPhotos.length < MAX_PHOTOS_PER_RUN && (
                  <button
                    type="button"
                    disabled={isCompressingPhotos}
                    onClick={() => photoInputRef.current?.click()}
                    className="w-full bg-slate-50 hover:bg-blue-50/70 border border-dashed border-slate-300 hover:border-blue-400 text-slate-600 hover:text-blue-700 rounded-xl py-2.5 px-3 text-xs font-bold flex items-center justify-center space-x-2 transition-all disabled:opacity-60"
                  >
                    {isCompressingPhotos ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin text-blue-600" />
                        <span>Otimizando foto(s)...</span>
                      </>
                    ) : (
                      <>
                        <ImagePlus className="w-4 h-4" />
                        <span>
                          {formPhotos.length === 0
                            ? 'Enviar uma ou mais fotos'
                            : 'Adicionar mais foto(s)'}
                        </span>
                      </>
                    )}
                  </button>
                )}

                {photoError && (
                  <p className="text-[11px] font-semibold text-rose-600 flex items-center space-x-1">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>{photoError}</span>
                  </p>
                )}

                <p className="text-[10px] text-slate-400">
                  As fotos são compactadas automaticamente e salvas offline neste aparelho.
                </p>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Observações / Percurso (Opcional)</label>
                <textarea
                  rows={2}
                  placeholder="Ex: Trote leve no parque..."
                  value={formNotes}
                  onChange={e => setFormNotes(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-slate-900 text-sm font-semibold focus:outline-none focus:border-blue-500 resize-none"
                />
              </div>

              <div className="pt-2 flex space-x-2.5">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="flex-1 bg-slate-100 hover:bg-slate-200 text-slate-700 py-3 rounded-xl font-bold text-sm transition-colors"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="flex-1 bg-blue-600 hover:bg-blue-700 text-white py-3 rounded-xl font-bold text-sm shadow-md shadow-blue-600/20 transition-all"
                >
                  Salvar Corrida
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Adjust Goals (Weekly & Monthly) */}
      {isGoalModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-xs rounded-3xl border border-slate-200 shadow-2xl p-6 space-y-4 animate-in fade-in">
            <h2 className="text-base font-extrabold text-slate-900">{t('goals.modalTitle')}</h2>
            <p className="text-xs text-slate-500">{t('goals.modalDesc')}</p>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">{t('goals.weeklyInput')}</label>
                <input
                  type="number"
                  min="1"
                  step="0.5"
                  value={tempWeeklyGoal}
                  onChange={e => setTempWeeklyGoal(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-slate-900 text-sm font-semibold focus:outline-none focus:border-blue-500"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">{t('goals.monthlyInput')}</label>
                <input
                  type="number"
                  min="1"
                  step="1"
                  value={tempGoal}
                  onChange={e => setTempGoal(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-slate-900 text-sm font-semibold focus:outline-none focus:border-blue-500"
                />
              </div>
            </div>

            <div className="flex space-x-2 pt-1">
              <button
                type="button"
                onClick={() => setIsGoalModalOpen(false)}
                className="flex-1 bg-slate-100 hover:bg-slate-200 text-slate-700 py-2.5 rounded-xl font-bold text-xs"
              >
                {t('buttons.cancel')}
              </button>
              <button
                type="button"
                onClick={() => {
                  const monthlyVal = parseFloat(tempGoal);
                  const weeklyVal = parseFloat(tempWeeklyGoal);
                  const nextMonthly = !isNaN(monthlyVal) && monthlyVal > 0 ? monthlyVal : monthlyGoal;
                  const nextWeekly = !isNaN(weeklyVal) && weeklyVal > 0 ? weeklyVal : weeklyGoal;
                  if (nextMonthly !== monthlyGoal) setMonthlyGoal(nextMonthly);
                  if (nextWeekly !== weeklyGoal) setWeeklyGoal(nextWeekly);
                  setIsGoalModalOpen(false);
                  checkGoalCelebration(runs, runs, weeklyGoal, nextWeekly, monthlyGoal, nextMonthly);
                }}
                className="flex-1 bg-blue-600 hover:bg-blue-700 text-white py-2.5 rounded-xl font-bold text-xs shadow-sm"
              >
                {t('goals.save')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Confirm Delete */}
      {deleteId && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-xs rounded-3xl border border-slate-200 shadow-2xl p-6 space-y-4 text-center animate-in fade-in">
            <div className="w-12 h-12 rounded-full bg-rose-50 text-rose-500 flex items-center justify-center mx-auto border border-rose-100">
              <AlertCircle className="w-6 h-6" />
            </div>
            <h2 className="text-base font-extrabold text-slate-900">{t('modals.deleteRunTitle')}</h2>
            <p className="text-xs text-slate-500">{t('modals.deleteRunDesc')}</p>

            <div className="flex space-x-2 pt-1">
              <button
                type="button"
                onClick={() => setDeleteId(null)}
                className="flex-1 bg-slate-100 hover:bg-slate-200 text-slate-700 py-2.5 rounded-xl font-bold text-xs"
              >
                {t('buttons.cancel')}
              </button>
              <button
                type="button"
                onClick={() => confirmDelete(deleteId)}
                className="flex-1 bg-rose-600 hover:bg-rose-700 text-white py-2.5 rounded-xl font-bold text-xs shadow-sm"
              >
                {t('buttons.delete')}
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Modal: Confirm Backup Restore */}
      {pendingBackup && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-xs rounded-3xl border border-slate-200 shadow-2xl p-6 space-y-4 animate-in fade-in">
            <div className="flex items-center space-x-2.5">
              <div className="w-10 h-10 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center border border-blue-100 shrink-0">
                <Upload className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base font-extrabold text-slate-900">Restaurar Backup</h2>
                <p className="text-[11px] text-slate-500">
                  {pendingBackup.runs.length} {pendingBackup.runs.length === 1 ? 'corrida encontrada' : 'corridas encontradas'}
                </p>
              </div>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Você já possui <strong>{runs.length}</strong> {runs.length === 1 ? 'corrida salva' : 'corridas salvas'} neste aparelho. Como deseja importar o arquivo?
            </p>
            <div className="space-y-2 pt-1">
              <button
                type="button"
                onClick={() => applyBackup(pendingBackup, 'merge')}
                className="w-full bg-blue-600 hover:bg-blue-700 text-white py-2.5 rounded-xl font-bold text-xs shadow-sm"
              >
                Mesclar com as corridas atuais
              </button>
              <button
                type="button"
                onClick={() => applyBackup(pendingBackup, 'replace')}
                className="w-full bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 py-2.5 rounded-xl font-bold text-xs"
              >
                Substituir todos os dados
              </button>
              <button
                type="button"
                onClick={() => setPendingBackup(null)}
                className="w-full bg-slate-100 hover:bg-slate-200 text-slate-700 py-2.5 rounded-xl font-bold text-xs"
              >
                Cancelar
              </button>
            </div>
          </div>
        </div>
      )}
      <SocialShareModal
        run={socialShareRun}
        shoeName={socialShareRun ? getShoeLabel(socialShareRun.shoeId) : undefined}
        gapPaceSec={
          socialShareRun && socialShareRun.elevationGain && socialShareRun.elevationGain > 0
            ? calculateGapPace(socialShareRun.paceSeconds, socialShareRun.distance, socialShareRun.elevationGain)
            : undefined
        }
        photos={socialShareRun ? photosByRun[socialShareRun.id] : undefined}
        athleteName={athleteMeta.name || stravaAthlete?.name || undefined}
        athleteAvatarUrl={athleteAvatarUrl}
        defaultShowAthleteBadge={athleteMeta.showOnShareCard}
        onClose={() => setSocialShareRun(null)}
      />
      <RunSplitsModal
        run={splitsRun}
        shoeLabel={splitsRun ? getShoeLabel(splitsRun.shoeId) : undefined}
        maxHrRef={
          trainingPlan?.analysis?.maxHr ||
          Math.round(208 - 0.7 * Math.max(14, Math.min(90, Number(userProfile.age) || 35)))
        }
        gapPaceSec={
          splitsRun && splitsRun.elevationGain && splitsRun.elevationGain > 0
            ? calculateGapPace(splitsRun.paceSeconds, splitsRun.distance, splitsRun.elevationGain)
            : splitsRun?.gapPaceSeconds
        }
        photos={splitsRun ? photosByRun[splitsRun.id] : undefined}
        onOpenPhoto={idx => {
          if (!splitsRun) return;
          const runPhotos = photosByRun[splitsRun.id] || [];
          if (runPhotos.length === 0) return;
          const [y, m, d] = splitsRun.date.split('-');
          setLightboxState({
            photos: runPhotos,
            index: idx,
            title: `${formatDistance(splitsRun.distance)} · ${d}/${m}/${y}`,
            runId: splitsRun.id,
          });
        }}
        onShare={r => setSocialShareRun(r)}
        onEdit={r => openEditModal(r)}
        onGenerateWorkoutPlan={(run, mode) => void handleGenerateWorkoutPlan(run, mode)}
        onClose={() => setSplitsRun(null)}
      />
      <WorkoutFocusPlanModal
        isOpen={workoutFocusState.open}
        loading={workoutFocusState.loading}
        error={workoutFocusState.error}
        focusMode={workoutFocusState.focusMode}
        plan={workoutFocusState.plan}
        onClose={() => setWorkoutFocusState(prev => ({ ...prev, open: false }))}
        onRetry={
          workoutFocusState.targetRun
            ? () => void handleGenerateWorkoutPlan(workoutFocusState.targetRun!, workoutFocusState.focusMode)
            : undefined
        }
      />
      {isRacePredictorOpen && (
        <RacePredictorModal
          runs={sortedRuns}
          onClose={() => setIsRacePredictorOpen(false)}
        />
      )}
      {isShoeModalOpen && (
        <ShoeTrackerModal
          shoes={shoes}
          onSaveShoe={handleSaveShoe}
          onDeleteShoe={handleDeleteShoe}
          onSetDefaultShoe={handleSetDefaultShoe}
          runs={runs}
          onClose={() => setIsShoeModalOpen(false)}
        />
      )}
      {isBadgesModalOpen && (
        <BadgesModal
          runs={runs}
          unlockedDates={unlockedBadges}
          onClose={() => setIsBadgesModalOpen(false)}
        />
      )}
      {lightboxState && (
        <PhotoLightboxModal
          photos={lightboxState.photos}
          initialIndex={lightboxState.index}
          title={lightboxState.title}
          onDeletePhoto={photoId => {
            if (lightboxState.isDraft) {
              handleRemoveFormPhoto(photoId);
              setLightboxState(prev => {
                if (!prev) return null;
                const filtered = prev.photos.filter(p => p.id !== photoId);
                if (filtered.length === 0) return null;
                return { ...prev, photos: filtered, index: Math.min(prev.index, filtered.length - 1) };
              });
            } else if (lightboxState.runId) {
              void handleDeleteSavedPhoto(lightboxState.runId, photoId);
            }
          }}
          onClose={() => setLightboxState(null)}
        />
      )}
      {isNotificationsModalOpen && (
        <NotificationsModal
          onPrefsChange={next => setNotifPrefs(next)}
          onClose={() => setIsNotificationsModalOpen(false)}
        />
      )}
      {isProfileModalOpen && (
        <AthleteProfileModal
          meta={athleteMeta}
          avatarUrl={athleteAvatarUrl}
          stravaAvatarUrl={stravaAthlete?.avatar || null}
          stravaAthleteName={stravaAthlete?.name || null}
          totalRuns={runs.length}
          totalKm={stats.totalKm}
          weeklyGoal={weeklyGoal}
          onSaveMeta={handleSaveAthleteMeta}
          onSaveAvatar={handleSaveAthleteAvatar}
          onRequirePasswordReset={() => setRequirePasswordReset(true)}
          onClose={() => setIsProfileModalOpen(false)}
        />
      )}
      {isPrivacyModalOpen && (
        <PrivacyPolicyModal onClose={() => setIsPrivacyModalOpen(false)} />
      )}
      {isLiveTrackerOpen && (
        <LiveTrackerModal
          shoes={shoes}
          onSaveRun={handleSaveLiveRun}
          onClose={() => setIsLiveTrackerOpen(false)}
        />
      )}
      <ForcePasswordResetModal
        isOpen={requirePasswordReset}
        onSuccess={() => {
          setRequirePasswordReset(false);
          setToast({
            title: 'Senha atualizada!',
            message: 'Sua nova senha foi salva com segurança.',
            icon: 'trophy',
          });
        }}
      />
      <GoalCelebration celebration={celebration} onClose={() => setCelebration(null)} />
      <MotivationToast toast={toast} onClose={() => setToast(null)} />
      <NewYearCelebration
        athleteName={athleteMeta.name || undefined}
        isSplashVisible={showSplash}
      />
      {showSplash && <SplashScreen onFinish={handleFinishSplash} />}
    </div>
  );
}
