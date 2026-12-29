/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo, useEffect } from 'react';
import {
  Mountain,
  TrendingUp,
  Compass,
  Trophy,
  Zap,
  ChevronRight,
  Info,
  Footprints,
  Sparkles,
  Loader2,
  Plus,
  AlertCircle,
  Trash2,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { normalizeAppLanguage } from '../i18n';
import WeekdaySelector, {
  normalizeAvailableDays,
  type WeekdayKey,
} from './WeekdaySelector';
import type { Run, UserProfile } from '../App';

export interface TrailUserProfile {
  age: string;
  weight: string;
  trailLevel: 'Iniciante Trilha' | 'Intermediário Montanha' | 'Avançado / Ultra';
  targetDistanceKm: string;
  targetDPlusMeters: string;
  terrainType: 'Estradão de Terra' | 'Trilha Técnica (Pedras/Raízes)' | 'Single Track' | 'Misto';
  daysPerWeek: string;
  availableDays?: WeekdayKey[];
}

export interface TrailWorkout {
  id?: string;
  day: string;
  type: 'Ladeira' | 'Longão D+' | 'Ritmo Trilha' | 'Leve' | 'Fortalecimento' | 'Prova Trail';
  distanceKm: number;
  targetDPlus: number;
  targetPaceOrHr: string;
  description: string;
}

export interface TrailTrainingPlan {
  title: string;
  summary: string;
  totalPlannedDPlus: number;
  workouts: TrailWorkout[];
  generatedAt?: string;
  source?: 'gemini' | 'algorithm' | string;
  notice?: string;
}

interface TrailModePanelProps {
  runs: Run[];
  userProfile?: UserProfile;
  onOpenRunDetails?: (run: Run) => void;
  onNewTrailRun?: () => void;
}

const TRAIL_PLAN_STORAGE_KEY = 'corridas_de_rua_trail_plan_v1';
const TRAIL_PROFILE_STORAGE_KEY = 'corridas_de_rua_trail_profile_v1';

function formatTime(secs: number): string {
  if (!secs || Number.isNaN(secs) || secs <= 0) return '-';
  const r = Math.round(secs);
  const h = Math.floor(r / 3600);
  const m = Math.floor((r % 3600) / 60);
  const s = r % 60;
  if (h > 0) return `${h}h ${m < 10 ? '0' : ''}${m}m`;
  return `${m}:${s < 10 ? '0' : ''}${s} min`;
}

function formatPace(secs: number): string {
  if (!secs || Number.isNaN(secs) || secs <= 0) return '-';
  const r = Math.round(secs);
  const m = Math.floor(r / 60);
  const s = r % 60;
  return `${m}:${s < 10 ? '0' : ''}${s} min/km`;
}

function formatBrDate(isoStr: string): string {
  if (!isoStr) return '';
  const parts = isoStr.split('-');
  return parts.length === 3 ? `${parts[2]}/${parts[1]}/${parts[0]}` : isoStr;
}

export function isTrailRun(run: Run): boolean {
  const distanceKm = typeof run.distance === 'number' ? run.distance : 0;
  const elevation = typeof run.elevationGain === 'number' ? run.elevationGain : 0;
  const hasTrailElevation =
    elevation >= 100 && (distanceKm > 0 ? elevation / distanceKm >= 15 : true);
  const rawType = String(run.type || '');
  const notesNormalized = String(run.notes || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  const hasTrailKeyword =
    rawType.toLowerCase() === 'trail' ||
    /\b(trail|trilha|montanha|serra|morro|subida|skyrun|mountain)\b/.test(notesNormalized);
  return hasTrailKeyword || hasTrailElevation;
}

function getWorkoutTypeBadgeClass(type: TrailWorkout['type']): string {
  switch (type) {
    case 'Ladeira':
      return 'bg-rose-100 text-rose-800 border-rose-200';
    case 'Longão D+':
      return 'bg-amber-100 text-amber-900 border-amber-200';
    case 'Ritmo Trilha':
      return 'bg-indigo-100 text-indigo-800 border-indigo-200';
    case 'Fortalecimento':
      return 'bg-emerald-100 text-emerald-800 border-emerald-200';
    case 'Prova Trail':
      return 'bg-purple-100 text-purple-800 border-purple-200';
    default:
      return 'bg-slate-100 text-slate-700 border-slate-200';
  }
}

export default function TrailModePanel({
  runs,
  userProfile,
  onOpenRunDetails,
  onNewTrailRun,
}: TrailModePanelProps) {
  const { t, i18n } = useTranslation();
  const currentLang = normalizeAppLanguage(i18n.resolvedLanguage || i18n.language);
  const formatNum = (n: number, decimals = 0) =>
    n.toLocaleString(currentLang, {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    });
  const formatDateLocal = (isoStr: string) => {
    if (!isoStr) return '';
    const parts = isoStr.split('-').map(Number);
    if (parts.length !== 3 || parts.some(Number.isNaN)) return formatBrDate(isoStr);
    const d = new Date(parts[0], parts[1] - 1, parts[2]);
    return d.toLocaleDateString(currentLang, { day: '2-digit', month: '2-digit', year: 'numeric' });
  };

  // Estados do Formulário do Treinador Trail IA
  const [profile, setProfile] = useState<TrailUserProfile>(() => {
    const initialDays = normalizeAvailableDays(
      userProfile?.availableDays,
      userProfile?.daysPerWeek || '4'
    );
    const defaults: TrailUserProfile = {
      age: userProfile?.age || '35',
      weight: userProfile?.weight || '70',
      trailLevel: 'Iniciante Trilha',
      targetDistanceKm: '15',
      targetDPlusMeters: '500',
      terrainType: 'Estradão de Terra',
      daysPerWeek: String(initialDays.length),
      availableDays: initialDays,
    };
    try {
      const saved = localStorage.getItem(TRAIL_PROFILE_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && typeof parsed === 'object') {
          const days = normalizeAvailableDays(
            parsed.availableDays,
            parsed.daysPerWeek || defaults.daysPerWeek
          );
          return {
            ...defaults,
            ...parsed,
            age: parsed.age || defaults.age,
            weight: parsed.weight || defaults.weight,
            daysPerWeek: String(days.length),
            availableDays: days,
          };
        }
      }
    } catch {
      // Ignore storage errors
    }
    return defaults;
  });

  const [isGenerating, setIsGenerating] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [generatedPlan, setGeneratedPlan] = useState<TrailTrainingPlan | null>(() => {
    try {
      const saved = localStorage.getItem(TRAIL_PLAN_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && Array.isArray(parsed.workouts) && parsed.workouts.length > 0) {
          return parsed as TrailTrainingPlan;
        }
      }
    } catch {
      // Ignore storage errors
    }
    return null;
  });

  useEffect(() => {
    try {
      localStorage.setItem(TRAIL_PROFILE_STORAGE_KEY, JSON.stringify(profile));
    } catch {
      // Ignore storage errors
    }
  }, [profile]);

  useEffect(() => {
    try {
      if (generatedPlan) {
        localStorage.setItem(TRAIL_PLAN_STORAGE_KEY, JSON.stringify(generatedPlan));
      } else {
        localStorage.removeItem(TRAIL_PLAN_STORAGE_KEY);
      }
    } catch {
      // Ignore storage errors
    }
  }, [generatedPlan]);

  // Filtrar corridas de Trail (tipo Trail, palavra-chave ou altimetria D+ >= 100m com >= 15m/km)
  const trailRuns = useMemo(() => {
    return runs
      .filter(isTrailRun)
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [runs]);

  // Métricas agregadas de Trail
  const metrics = useMemo(() => {
    const totalRunsCount = trailRuns.length;
    const totalDPlus = Math.round(trailRuns.reduce((acc, r) => acc + (r.elevationGain || 0), 0));
    const totalKm = trailRuns.reduce((acc, r) => acc + r.distance, 0);
    const avgDPlusPerKm = totalKm > 0 ? Math.round(totalDPlus / totalKm) : 0;
    const equivalentKm = totalKm + totalDPlus / 100;
    const maxDPlusRun =
      trailRuns.length > 0
        ? trailRuns.reduce(
            (max, r) => ((r.elevationGain || 0) > (max.elevationGain || 0) ? r : max),
            trailRuns[0]
          )
        : null;

    return {
      totalRunsCount,
      totalDPlus,
      totalKm,
      avgDPlusPerKm,
      equivalentKm,
      maxDPlusRun,
    };
  }, [trailRuns]);

  // Gerador de Planilha de Trail via Backend Gemini IA
  const handleGenerateTrailPlan = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setIsGenerating(true);

    try {
      const response = await fetch('/api/generate-trail-plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          age: profile.age,
          weight: profile.weight,
          trailLevel: profile.trailLevel,
          targetDistanceKm: profile.targetDistanceKm,
          targetDPlusMeters: profile.targetDPlusMeters,
          terrainType: profile.terrainType,
          availableDays: normalizeAvailableDays(profile.availableDays, profile.daysPerWeek),
          daysPerWeek: String(normalizeAvailableDays(profile.availableDays, profile.daysPerWeek).length),
          language: normalizeAppLanguage(i18n.resolvedLanguage || i18n.language),
          runs,
        }),
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        setErrorMsg(
          typeof data?.error === 'string' && data.error.trim()
            ? data.error
            : t('trail.errorGeneric')
        );
        return;
      }

      if (!data || !Array.isArray(data.workouts) || data.workouts.length === 0) {
        setErrorMsg(t('trail.errorEmpty'));
        return;
      }

      setGeneratedPlan(data as TrailTrainingPlan);
    } catch {
      setErrorMsg(t('trail.errorConnection'));
    } finally {
      setIsGenerating(false);
    }
  };

  return (
    <div className="space-y-5 pb-12 animate-in fade-in">
      {/* Header do Modo Trail */}
      <div className="bg-gradient-to-r from-stone-900 via-amber-950 to-stone-900 text-white rounded-3xl p-5 shadow-xl border border-amber-500/20 relative overflow-hidden">
        <div className="absolute right-[-28px] top-[-24px] opacity-10 pointer-events-none">
          <Mountain className="w-56 h-56 text-amber-400" />
        </div>

        <div className="relative z-10 space-y-2.5">
          <div className="flex items-center space-x-2">
            <span className="bg-amber-500/20 text-amber-300 border border-amber-500/30 text-[10px] font-extrabold uppercase tracking-wider px-2.5 py-1 rounded-full inline-flex items-center gap-1.5">
              <Mountain className="w-3.5 h-3.5 text-amber-400" />
              {t('trail.badge')}
            </span>
          </div>

          <h1 className="text-xl font-black tracking-tight text-stone-100">
            {t('trail.headerTitle')}
          </h1>

          <p className="text-xs text-stone-300 leading-relaxed">
            {t('trail.headerDesc')}
          </p>
        </div>
      </div>

      {/* Cards de Métricas Principais */}
      <div className="grid grid-cols-2 gap-3">
        <div className="bg-white border border-stone-200 rounded-2xl p-4 shadow-sm hover:shadow-md transition-shadow space-y-1">
          <div className="flex items-center justify-between text-amber-600">
            <span className="text-[11px] font-extrabold uppercase tracking-wider text-stone-500">
              {t('trail.gainTitle')}
            </span>
            <TrendingUp className="w-4 h-4 text-amber-600" />
          </div>
          <div className="text-xl font-black text-stone-900">
            {formatNum(metrics.totalDPlus)}{' '}
            <span className="text-xs font-bold text-stone-500">m</span>
          </div>
          <p className="text-[10px] text-stone-500">
            {t('trail.gainDesc', { value: formatNum(metrics.totalDPlus) })}
          </p>
        </div>

        <div className="bg-white border border-stone-200 rounded-2xl p-4 shadow-sm hover:shadow-md transition-shadow space-y-1">
          <div className="flex items-center justify-between text-emerald-600">
            <span className="text-[11px] font-extrabold uppercase tracking-wider text-stone-500">
              {t('trail.densityTitle')}
            </span>
            <Compass className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="text-xl font-black text-stone-900">
            {metrics.avgDPlusPerKm}{' '}
            <span className="text-xs font-bold text-stone-500">m/km</span>
          </div>
          <p className="text-[10px] text-stone-500">{t('trail.densityDesc')}</p>
        </div>

        <div className="bg-white border border-stone-200 rounded-2xl p-4 shadow-sm hover:shadow-md transition-shadow space-y-1">
          <div className="flex items-center justify-between text-blue-600">
            <span className="text-[11px] font-extrabold uppercase tracking-wider text-stone-500">
              {t('trail.flatEffortTitle')}
            </span>
            <Zap className="w-4 h-4 text-blue-600" />
          </div>
          <div className="text-xl font-black text-stone-900">
            {formatNum(metrics.equivalentKm, 1)}{' '}
            <span className="text-xs font-bold text-stone-500">km</span>
          </div>
          <p className="text-[10px] text-stone-500">{t('trail.flatEffortDesc')}</p>
        </div>

        <div className="bg-white border border-stone-200 rounded-2xl p-4 shadow-sm hover:shadow-md transition-shadow space-y-1">
          <div className="flex items-center justify-between text-purple-600">
            <span className="text-[11px] font-extrabold uppercase tracking-wider text-stone-500">
              {t('trail.maxGainTitle')}
            </span>
            <Trophy className="w-4 h-4 text-purple-600" />
          </div>
          <div className="text-xl font-black text-stone-900">
            {Math.round(metrics.maxDPlusRun?.elevationGain || 0)}{' '}
            <span className="text-xs font-bold text-stone-500">m</span>
          </div>
          <p className="text-[10px] text-stone-500">{t('trail.maxGainDesc')}</p>
        </div>
      </div>

      {/* SEÇÃO DO TREINADOR IA TRAIL */}
      <div className="bg-white border border-amber-200/80 rounded-3xl p-5 shadow-md space-y-4">
        <div className="flex items-center space-x-3">
          <div className="w-10 h-10 rounded-2xl bg-amber-500 text-white flex items-center justify-center shadow-sm shrink-0">
            <Sparkles className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h2 className="text-base font-black text-stone-900">{t('trail.coachTitle')}</h2>
            <p className="text-xs text-stone-500">
              {t('trail.coachSubtitle')}
            </p>
          </div>
        </div>

        <form onSubmit={handleGenerateTrailPlan} className="space-y-3">
          <div className="grid grid-cols-1 gap-3">
            <div>
              <label className="block text-xs font-bold text-stone-700 mb-1">
                {t('trail.levelLabel')}
              </label>
              <select
                value={profile.trailLevel}
                onChange={e =>
                  setProfile({
                    ...profile,
                    trailLevel: e.target.value as TrailUserProfile['trailLevel'],
                  })
                }
                className="w-full bg-stone-50 border border-stone-200 rounded-xl px-3 py-2 text-xs font-semibold text-stone-900 focus:outline-none focus:border-amber-500"
              >
                <option value="Iniciante Trilha">{t('trail.levelBeginner')}</option>
                <option value="Intermediário Montanha">{t('trail.levelIntermediate')}</option>
                <option value="Avançado / Ultra">{t('trail.levelAdvanced')}</option>
              </select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-stone-700 mb-1">
                  {t('trail.targetDistLabel')}
                </label>
                <input
                  type="number"
                  min={1}
                  max={250}
                  step="0.5"
                  value={profile.targetDistanceKm}
                  onChange={e => setProfile({ ...profile, targetDistanceKm: e.target.value })}
                  placeholder={t('trail.targetDistPlaceholder')}
                  required
                  className="w-full bg-stone-50 border border-stone-200 rounded-xl px-3 py-2 text-xs font-semibold text-stone-900 focus:outline-none focus:border-amber-500"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-stone-700 mb-1">
                  {t('trail.targetDPlusLabel')}
                </label>
                <input
                  type="number"
                  min={0}
                  max={15000}
                  step="10"
                  value={profile.targetDPlusMeters}
                  onChange={e => setProfile({ ...profile, targetDPlusMeters: e.target.value })}
                  placeholder={t('trail.targetDPlusPlaceholder')}
                  required
                  className="w-full bg-stone-50 border border-stone-200 rounded-xl px-3 py-2 text-xs font-semibold text-stone-900 focus:outline-none focus:border-amber-500"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-stone-700 mb-1">
                {t('trail.terrainLabel')}
              </label>
              <select
                value={profile.terrainType}
                onChange={e =>
                  setProfile({
                    ...profile,
                    terrainType: e.target.value as TrailUserProfile['terrainType'],
                  })
                }
                className="w-full bg-stone-50 border border-stone-200 rounded-xl px-3 py-2 text-xs font-semibold text-stone-900 focus:outline-none focus:border-amber-500"
              >
                <option value="Estradão de Terra">{t('trail.terrainDirt')}</option>
                <option value="Trilha Técnica (Pedras/Raízes)">{t('trail.terrainTechnical')}</option>
                <option value="Single Track">{t('trail.terrainSingle')}</option>
                <option value="Misto">{t('trail.terrainMixed')}</option>
              </select>
            </div>

            <WeekdaySelector
              value={normalizeAvailableDays(profile.availableDays, profile.daysPerWeek)}
              onChange={nextDays =>
                setProfile({
                  ...profile,
                  availableDays: nextDays,
                  daysPerWeek: String(nextDays.length),
                })
              }
              accent="amber"
              minDays={1}
            />

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-stone-700 mb-1">{t('trail.ageLabel')}</label>
                <input
                  type="number"
                  min={12}
                  max={100}
                  value={profile.age}
                  onChange={e => setProfile({ ...profile, age: e.target.value })}
                  placeholder="35"
                  className="w-full bg-stone-50 border border-stone-200 rounded-xl px-3 py-2 text-xs font-semibold text-stone-900 focus:outline-none focus:border-amber-500"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-stone-700 mb-1">{t('trail.weightLabel')}</label>
                <input
                  type="number"
                  min={30}
                  max={250}
                  value={profile.weight}
                  onChange={e => setProfile({ ...profile, weight: e.target.value })}
                  placeholder="70"
                  className="w-full bg-stone-50 border border-stone-200 rounded-xl px-3 py-2 text-xs font-semibold text-stone-900 focus:outline-none focus:border-amber-500"
                />
              </div>
            </div>
          </div>

          <button
            type="submit"
            disabled={isGenerating}
            className="w-full bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white font-extrabold py-2.5 px-4 rounded-xl text-xs flex items-center justify-center space-x-2 shadow-sm transition-colors cursor-pointer"
          >
            {isGenerating ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>{t('trail.generating')}</span>
              </>
            ) : (
              <>
                <Sparkles className="w-4 h-4" />
                <span>{t('trail.generateBtn')}</span>
              </>
            )}
          </button>
        </form>

        {errorMsg && (
          <div className="bg-rose-50 border border-rose-200 text-rose-700 rounded-xl px-3.5 py-2.5 text-xs flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* RESULTADO DA PLANILHA TRAIL GERADA */}
        {generatedPlan && (
          <div className="pt-4 border-t border-stone-200 space-y-3.5 animate-in fade-in">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="bg-amber-100 text-amber-900 text-[10px] font-extrabold uppercase px-2.5 py-0.5 rounded-md">
                    {t('trail.planBadge')}
                  </span>
                  <span
                    className={`text-[10px] font-bold px-2 py-0.5 rounded-md border ${
                      generatedPlan.source === 'gemini'
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : 'bg-slate-100 text-slate-700 border-slate-200'
                    }`}
                  >
                    {generatedPlan.source === 'gemini' ? t('trail.sourceGemini') : t('trail.sourceLocal')}
                  </span>
                </div>
                <h3 className="text-base font-black text-stone-900 mt-1.5 leading-snug">
                  {generatedPlan.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setGeneratedPlan(null)}
                title={t('trail.clearPlan')}
                aria-label={t('trail.clearPlan')}
                className="p-1.5 rounded-lg text-stone-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer shrink-0"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>

            {generatedPlan.notice && generatedPlan.source !== 'gemini' && (
              <div className="bg-slate-50 border border-slate-200 text-slate-600 rounded-xl px-3 py-2 text-[11px] flex items-start gap-2 leading-snug">
                <Info className="w-3.5 h-3.5 shrink-0 mt-0.5 text-slate-500" />
                <span>{generatedPlan.notice}</span>
              </div>
            )}

            {generatedPlan.summary && (
              <p className="text-xs text-stone-600 leading-relaxed">{generatedPlan.summary}</p>
            )}

            <div className="bg-amber-50/80 border border-amber-200/80 rounded-xl px-3.5 py-2 flex items-center justify-between">
              <span className="text-[11px] font-bold text-amber-900">
                {t('trail.totalPlannedLabel')}
              </span>
              <span className="text-sm font-black text-amber-700">
                +{formatNum(generatedPlan.totalPlannedDPlus)} m D+
              </span>
            </div>

            <div className="space-y-2.5">
              {generatedPlan.workouts.map((w, idx) => (
                <div
                  key={w.id || idx}
                  className="bg-stone-50 border border-stone-200 rounded-2xl p-3.5 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-black text-stone-900">{w.day}</span>
                    <span
                      className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${getWorkoutTypeBadgeClass(w.type)}`}
                    >
                      {t(`trail.workoutTypes.${w.type}`, { defaultValue: w.type })}
                    </span>
                  </div>
                  <div className="flex items-center flex-wrap gap-x-2 text-[11px] font-bold text-stone-700">
                    {w.distanceKm > 0 && <span>{formatNum(w.distanceKm, w.distanceKm % 1 === 0 ? 0 : 1)} km</span>}
                    {w.targetDPlus > 0 && (
                      <span className="text-amber-700">• +{w.targetDPlus}m D+</span>
                    )}
                    {w.targetPaceOrHr && (
                      <span className="text-stone-500">• {w.targetPaceOrHr}</span>
                    )}
                  </div>
                  <p className="text-xs text-stone-600 leading-relaxed">{w.description}</p>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Card Destaque: Maior Desafio / Recorde de Elevação */}
      {metrics.maxDPlusRun && (
        <div className="bg-gradient-to-r from-amber-50 to-orange-50 border border-amber-200/80 rounded-2xl p-4 flex items-center justify-between gap-3">
          <div className="flex items-center space-x-3 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-amber-500 text-white flex items-center justify-center shrink-0 shadow-sm">
              <Mountain className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <span className="text-[10px] font-extrabold uppercase tracking-wider text-amber-800 block">
                {t('trail.maxChallengeLabel')}
              </span>
              <h3 className="text-sm font-black text-stone-900 truncate">
                {t('trail.maxChallengeValue', {
                  dist: formatNum(metrics.maxDPlusRun.distance, 2),
                  ele: Math.round(metrics.maxDPlusRun.elevationGain || 0),
                })}
              </h3>
              <p className="text-[11px] text-stone-600 mt-0.5 truncate">
                {formatDateLocal(metrics.maxDPlusRun.date)} • Pace: {formatPace(metrics.maxDPlusRun.paceSeconds)}
              </p>
            </div>
          </div>
          {onOpenRunDetails && (
            <button
              type="button"
              onClick={() => onOpenRunDetails(metrics.maxDPlusRun!)}
              className="px-3 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-bold shrink-0 transition-colors cursor-pointer"
            >
              {t('trail.detailsBtn')}
            </button>
          )}
        </div>
      )}

      {/* Dicas rápidas de Trail Running */}
      <div className="bg-stone-900 text-stone-100 rounded-3xl p-5 space-y-3 border border-stone-800">
        <div className="flex items-center space-x-2 text-amber-400">
          <Info className="w-5 h-5 shrink-0" />
          <h3 className="text-sm font-extrabold">{t('trail.tipsTitle')}</h3>
        </div>
        <ul className="grid grid-cols-1 gap-2.5 text-xs text-stone-300">
          <li className="bg-stone-800/80 p-3 rounded-xl space-y-1">
            <span className="font-bold text-amber-300 block">{t('trail.tip1Title')}</span>
            {t('trail.tip1Body')}
          </li>
          <li className="bg-stone-800/80 p-3 rounded-xl space-y-1">
            <span className="font-bold text-amber-300 block">{t('trail.tip2Title')}</span>
            {t('trail.tip2Body')}
          </li>
          <li className="bg-stone-800/80 p-3 rounded-xl space-y-1">
            <span className="font-bold text-amber-300 block">{t('trail.tip3Title')}</span>
            {t('trail.tip3Body')}
          </li>
        </ul>
      </div>

      {/* Histórico Filtrado: Apenas Corridas Trail / Montanha */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center space-x-2">
            <Mountain className="w-5 h-5 text-amber-600" />
            <h2 className="text-base font-extrabold text-stone-900">
              {t('trail.historyTitle', { count: trailRuns.length })}
            </h2>
          </div>
        </div>

        {trailRuns.length === 0 ? (
          <div className="bg-stone-50 border border-stone-200 rounded-2xl p-6 text-center space-y-3">
            <Footprints className="w-10 h-10 text-stone-400 mx-auto" />
            <h3 className="text-sm font-bold text-stone-800">
              {t('trail.emptyTitle')}
            </h3>
            <p className="text-xs text-stone-500 max-w-sm mx-auto leading-relaxed">
              {t('trail.emptyDescPrefix')} <strong>{t('trail.emptyDescEle')}</strong>{' '}
              {t('trail.emptyDescMid')} <strong>{t('trail.emptyDescKeyword')}</strong>{' '}
              {t('trail.emptyDescSuffix')}
            </p>
            {onNewTrailRun && (
              <button
                type="button"
                onClick={onNewTrailRun}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold transition-colors cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                {t('trail.newRunBtn')}
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-2.5">
            {trailRuns.map(run => {
              const density =
                run.elevationGain && run.distance > 0
                  ? Math.round(run.elevationGain / run.distance)
                  : 0;

              return (
                <div
                  key={run.id}
                  onClick={() => onOpenRunDetails?.(run)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={e => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onOpenRunDetails?.(run);
                    }
                  }}
                  className="bg-white border border-stone-200 hover:border-amber-400 rounded-2xl p-3.5 shadow-xs transition-all cursor-pointer flex items-center justify-between gap-3 group"
                >
                  <div className="flex items-center space-x-3 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-amber-100 text-amber-800 flex items-center justify-center font-bold text-xs shrink-0 group-hover:bg-amber-500 group-hover:text-white transition-colors">
                      <Mountain className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center space-x-2">
                        <span className="text-xs font-black text-stone-900">
                          {formatNum(run.distance, 2)} km
                        </span>
                        <span className="text-[10px] font-extrabold bg-stone-100 text-stone-700 px-2 py-0.5 rounded-md border border-stone-200">
                          {formatTime(run.timeSeconds)}
                        </span>
                      </div>
                      <div className="flex items-center flex-wrap gap-x-1.5 text-[11px] text-stone-500 mt-1">
                        <span>{formatDateLocal(run.date)}</span>
                        <span>•</span>
                        <span>{formatPace(run.paceSeconds)}</span>
                        {run.avgHr && (
                          <>
                            <span>•</span>
                            <span>{run.avgHr} bpm</span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center space-x-2 shrink-0">
                    <div className="text-right">
                      <div className="text-xs font-black text-amber-700 flex items-center justify-end space-x-1">
                        <TrendingUp className="w-3.5 h-3.5 text-amber-600 inline" />
                        <span>+{Math.round(run.elevationGain || 0)}m D+</span>
                      </div>
                      <div className="text-[10px] font-semibold text-stone-400">
                        {density} m/km
                      </div>
                    </div>
                    <ChevronRight className="w-4 h-4 text-stone-400 group-hover:text-stone-700 transition-colors" />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
