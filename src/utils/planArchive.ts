/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { TrainingPlan } from '../App';

export const ARCHIVED_PLANS_STORAGE_KEY = 'corridas_de_rua_plan_archive_v1';
export const MAX_ARCHIVED_PLANS = 20;

export interface ArchivedTrainingPlan {
  id: string;
  archivedAt: string; // YYYY-MM-DD
  goal?: string;
  duration?: 'weekly' | 'monthly';
  level?: string;
  completedCount: number;
  totalCount: number;
  plan: TrainingPlan;
}

function getLocalTodayStr(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
    now.getDate()
  ).padStart(2, '0')}`;
}

export function loadArchivedPlans(): ArchivedTrainingPlan[] {
  try {
    const raw = localStorage.getItem(ARCHIVED_PLANS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return sanitizeArchivedPlans(parsed) || [];
  } catch {
    return [];
  }
}

export function saveArchivedPlans(plans: ArchivedTrainingPlan[]): void {
  try {
    localStorage.setItem(
      ARCHIVED_PLANS_STORAGE_KEY,
      JSON.stringify(plans.slice(0, MAX_ARCHIVED_PLANS))
    );
  } catch (err) {
    console.error('Failed to save archived plans:', err);
  }
}

export function sanitizeArchivedPlans(raw: unknown): ArchivedTrainingPlan[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  return raw
    .filter(
      (item): item is Record<string, any> =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof item.id === 'string' &&
        typeof item.archivedAt === 'string' &&
        Boolean(item.plan) &&
        typeof item.plan === 'object' &&
        Array.isArray(item.plan.workouts)
    )
    .slice(0, MAX_ARCHIVED_PLANS)
    .map(item => {
      const workouts = item.plan.workouts as any[];
      const totalCount =
        typeof item.totalCount === 'number' && item.totalCount >= 0
          ? item.totalCount
          : workouts.length;
      const completedCount =
        typeof item.completedCount === 'number' && item.completedCount >= 0
          ? Math.min(totalCount, item.completedCount)
          : workouts.filter(w => w?.completed === true).length;

      return {
        id: item.id,
        archivedAt: /^\d{4}-\d{2}-\d{2}$/.test(item.archivedAt)
          ? item.archivedAt
          : getLocalTodayStr(),
        ...(typeof item.goal === 'string' && item.goal.trim() ? { goal: item.goal.trim().slice(0, 120) } : {}),
        ...(item.duration === 'weekly' || item.duration === 'monthly'
          ? { duration: item.duration }
          : {}),
        ...(typeof item.level === 'string' && item.level.trim() ? { level: item.level.trim().slice(0, 40) } : {}),
        completedCount,
        totalCount,
        plan: item.plan as TrainingPlan,
      };
    });
}

export function createArchivedPlanEntry(
  plan: TrainingPlan,
  meta: {
    goal?: string;
    duration?: 'weekly' | 'monthly';
    level?: string;
    completedCount?: number;
  } = {}
): ArchivedTrainingPlan {
  const totalCount = Array.isArray(plan.workouts) ? plan.workouts.length : 0;
  const fallbackCompleted = Array.isArray(plan.workouts)
    ? plan.workouts.filter(w => w?.completed === true).length
    : 0;
  const completedCount = Math.min(
    totalCount,
    typeof meta.completedCount === 'number' ? meta.completedCount : fallbackCompleted
  );

  const detectedGoal =
    meta.goal?.trim() ||
    plan.analysis?.detectedGoal?.trim() ||
    undefined;

  return {
    id: `arch-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    archivedAt: getLocalTodayStr(),
    ...(detectedGoal ? { goal: detectedGoal.slice(0, 120) } : {}),
    ...(meta.duration === 'weekly' || meta.duration === 'monthly'
      ? { duration: meta.duration }
      : {}),
    ...(meta.level?.trim() ? { level: meta.level.trim().slice(0, 40) } : {}),
    completedCount,
    totalCount,
    plan,
  };
}

export function formatArchiveDate(isoDate: string): string {
  const parts = isoDate.slice(0, 10).split('-').map(Number);
  if (parts.length !== 3 || parts.some(isNaN)) return isoDate;
  return `${String(parts[2]).padStart(2, '0')}/${String(parts[1]).padStart(2, '0')}/${parts[0]}`;
}
