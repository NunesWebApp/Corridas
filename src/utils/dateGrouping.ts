/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { Run } from '../App';

export interface MonthGroup {
  yearMonth: string; // "YYYY-MM"
  year: number;
  monthIndex: number; // 0..11
  label: string; // e.g. "Dezembro 2026"
  shortLabel: string; // e.g. "Dez/26"
  runs: Run[];
  runCount: number;
  totalKm: number;
  roadKm: number;
  trailKm: number;
  equivalentKm: number; // Naismith: totalKm + totalElevationGain / 100
  totalTimeSeconds: number;
  avgPaceSeconds: number;
  totalElevationGain: number; // Ganho total D+ acumulado no mês
  trailRunsCount: number; // Total de treinos de trilha no mês
  roadRunsCount: number; // Total de treinos de asfalto/pista no mês
}

function isTrailEntry(run: Run): boolean {
  if (run.type === 'Trail') return true;
  const distanceKm = typeof run.distance === 'number' ? run.distance : 0;
  const elevation = typeof run.elevationGain === 'number' ? run.elevationGain : 0;
  if (elevation >= 100 && (distanceKm > 0 ? elevation / distanceKm >= 15 : true)) {
    return true;
  }
  const notesNormalized = String(run.notes || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  return /\b(trail|trilha|montanha|serra|morro|subida|skyrun|mountain)\b/.test(notesNormalized);
}

const PT_MONTH_NAMES = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
];

const PT_MONTH_SHORT = [
  'Jan',
  'Fev',
  'Mar',
  'Abr',
  'Mai',
  'Jun',
  'Jul',
  'Ago',
  'Set',
  'Out',
  'Nov',
  'Dez',
];

function capitalize(str: string): string {
  if (!str) return str;
  return str.charAt(0).toUpperCase() + str.slice(1);
}

export function getMonthLabel(yearMonth: string, locale = 'pt-BR'): string {
  const parts = yearMonth.split('-');
  if (parts.length !== 2) return yearMonth;
  const year = parseInt(parts[0], 10);
  const monthIndex = parseInt(parts[1], 10) - 1;
  if (!Number.isFinite(year) || monthIndex < 0 || monthIndex > 11) return yearMonth;

  try {
    const formatted = new Intl.DateTimeFormat(locale, {
      month: 'long',
      year: 'numeric',
    }).format(new Date(year, monthIndex, 1));
    return capitalize(formatted.replace(/\s+de\s+/i, ' '));
  } catch {
    return `${PT_MONTH_NAMES[monthIndex]} ${year}`;
  }
}

export function getMonthShortLabel(yearMonth: string, locale = 'pt-BR'): string {
  const parts = yearMonth.split('-');
  if (parts.length !== 2) return yearMonth;
  const year = parseInt(parts[0], 10);
  const monthIndex = parseInt(parts[1], 10) - 1;
  if (!Number.isFinite(year) || monthIndex < 0 || monthIndex > 11) return yearMonth;

  const yy = String(year).slice(-2);
  try {
    const m = new Intl.DateTimeFormat(locale, { month: 'short' })
      .format(new Date(year, monthIndex, 1))
      .replace('.', '');
    return `${capitalize(m)}/${yy}`;
  } catch {
    return `${PT_MONTH_SHORT[monthIndex]}/${yy}`;
  }
}

export function getWeekdayLabels(locale = 'pt-BR'): string[] {
  // Monday (2024-01-01 was a Monday) through Sunday
  try {
    const fmt = new Intl.DateTimeFormat(locale, { weekday: 'short' });
    return Array.from({ length: 7 }, (_, i) => {
      const raw = fmt.format(new Date(2024, 0, 1 + i)).replace('.', '');
      return capitalize(raw).slice(0, 3);
    });
  } catch {
    return ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'];
  }
}

export function groupRunsByMonth(runs: Run[], locale = 'pt-BR'): MonthGroup[] {
  const groups: Record<string, Run[]> = {};

  for (const run of runs) {
    if (!run.date || run.date.length < 7) continue;
    const key = run.date.slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(key)) continue;
    if (!groups[key]) groups[key] = [];
    groups[key].push(run);
  }

  const sortedKeys = Object.keys(groups).sort((a, b) => b.localeCompare(a));

  return sortedKeys.map(key => {
    const [yearStr, monthStr] = key.split('-');
    const year = parseInt(yearStr, 10);
    const monthIndex = parseInt(monthStr, 10) - 1;
    const monthRuns = [...groups[key]].sort((a, b) => {
      const dateCmp = b.date.localeCompare(a.date);
      if (dateCmp !== 0) return dateCmp;
      return (b.startTime || '').localeCompare(a.startTime || '');
    });

    const totalKm = monthRuns.reduce((sum, r) => sum + r.distance, 0);
    const totalTimeSeconds = monthRuns.reduce((sum, r) => sum + r.timeSeconds, 0);
    const totalElevationGain = monthRuns.reduce((sum, r) => sum + (r.elevationGain || 0), 0);
    const avgPaceSeconds = totalKm > 0 ? totalTimeSeconds / totalKm : 0;
    let trailRunsCount = 0;
    let trailKm = 0;
    for (const r of monthRuns) {
      if (isTrailEntry(r)) {
        trailRunsCount += 1;
        trailKm += r.distance;
      }
    }
    const roadRunsCount = monthRuns.length - trailRunsCount;
    const roadKm = Math.max(0, totalKm - trailKm);
    const roundedElevation = Math.round(totalElevationGain);
    const equivalentKm = Number((totalKm + roundedElevation / 100).toFixed(2));

    return {
      yearMonth: key,
      year,
      monthIndex,
      label: getMonthLabel(key, locale),
      shortLabel: getMonthShortLabel(key, locale),
      runs: monthRuns,
      runCount: monthRuns.length,
      totalKm: Number(totalKm.toFixed(2)),
      roadKm: Number(roadKm.toFixed(2)),
      trailKm: Number(trailKm.toFixed(2)),
      equivalentKm,
      totalTimeSeconds,
      avgPaceSeconds,
      totalElevationGain: roundedElevation,
      trailRunsCount,
      roadRunsCount,
    };
  });
}

export function shiftYearMonth(yearMonth: string, deltaMonths: number): string {
  const parts = yearMonth.split('-');
  if (parts.length !== 2) return yearMonth;
  const year = parseInt(parts[0], 10);
  const monthIndex = parseInt(parts[1], 10) - 1;
  if (!Number.isFinite(year) || !Number.isFinite(monthIndex)) return yearMonth;

  const d = new Date(year, monthIndex + deltaMonths, 1);
  const nextY = d.getFullYear();
  const nextM = String(d.getMonth() + 1).padStart(2, '0');
  return `${nextY}-${nextM}`;
}

export function getCurrentLocalYearMonth(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}
