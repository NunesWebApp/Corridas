/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { Run, TrainingPlan, GeneratedWorkout } from '../App';

export type WorkoutSyncStatus = 'completed' | 'skipped' | 'overdue' | 'today' | 'upcoming';

export interface SyncedWorkoutItem {
  index: number;
  workoutId: string;
  workout: GeneratedWorkout;
  scheduledDate: string | null; // YYYY-MM-DD
  scheduledDateBr: string | null; // DD/MM
  status: WorkoutSyncStatus;
  completionSource: 'linked' | 'auto' | 'manual' | null;
  matchedRun: Run | null;
  doneOnDifferentDay?: boolean;
}

export interface ExtraPlanRun {
  run: Run;
  dateBr: string; // DD/MM
  weekdayShort: string; // Seg, Ter, Qua...
}

export interface PlanSyncSummary {
  items: SyncedWorkoutItem[];
  extraRuns: ExtraPlanRun[];
  extraKm: number;
  plannedDoneKm: number;
  totalDoneKm: number;
  completedCount: number;
  skippedCount: number;
  overdueCount: number;
  todayItem: SyncedWorkoutItem | null;
  overdueItems: SyncedWorkoutItem[];
  activeTotal: number; // total minus skipped
  progressPct: number;
  planStartDate: string;
}

const WEEKDAY_SHORT = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

const WEEKDAY_MAP: Array<{ pattern: RegExp; dow: number }> = [
  { pattern: /segunda|seg\b/i, dow: 1 },
  { pattern: /ter[çc]a|ter\b/i, dow: 2 },
  { pattern: /quarta|qua\b/i, dow: 3 },
  { pattern: /quinta|qui\b/i, dow: 4 },
  { pattern: /sexta|sex\b/i, dow: 5 },
  { pattern: /s[áa]bado|s[áa]b\b/i, dow: 6 },
  { pattern: /domingo|dom\b/i, dow: 7 },
];

export function getWorkoutStableId(w: GeneratedWorkout, index: number): string {
  return w.id || `w-${index}`;
}

function parseIsoLocal(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d);
}

function toIsoLocal(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function toShortBr(iso: string): string {
  const parts = iso.split('-');
  return parts.length === 3 ? `${parts[2]}/${parts[1]}` : iso;
}

function getMondayOf(d: Date): Date {
  const copy = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const day = copy.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  copy.setDate(copy.getDate() + diff);
  return copy;
}

function dayDiff(isoA: string, isoB: string): number {
  const a = parseIsoLocal(isoA).getTime();
  const b = parseIsoLocal(isoB).getTime();
  return Math.round((a - b) / (24 * 60 * 60 * 1000));
}

function parseWeekday(label: string): number | null {
  for (const entry of WEEKDAY_MAP) {
    if (entry.pattern.test(label)) return entry.dow;
  }
  return null;
}

function parseWeekNumber(label: string): number {
  const match = label.match(/(?:sem|semana)\s*(\d+)/i);
  if (!match) return 1;
  const n = parseInt(match[1], 10);
  return !isNaN(n) && n >= 1 && n <= 12 ? n : 1;
}

function resolveScheduledDate(dayLabel: string, planStartDate: string, isMultiWeek: boolean): string | null {
  const dow = parseWeekday(dayLabel);
  if (!dow) return null;

  const weekNum = parseWeekNumber(dayLabel);
  const start = parseIsoLocal(planStartDate);

  if (isMultiWeek) {
    const monday = getMondayOf(start);
    const target = new Date(monday);
    target.setDate(monday.getDate() + (weekNum - 1) * 7 + (dow - 1));
    return toIsoLocal(target);
  }

  // Single-week plan: pick the first occurrence of that weekday >= planStartDate
  // so generating a plan mid-week doesn't immediately flag earlier days as missed.
  const startDow = start.getDay() === 0 ? 7 : start.getDay();
  const offset = (dow - startDow + 7) % 7;
  const target = new Date(start);
  target.setDate(start.getDate() + offset + (weekNum - 1) * 7);
  return toIsoLocal(target);
}

function scoreAutoMatch(w: GeneratedWorkout, scheduledDate: string | null, r: Run, planStartDate: string): number {
  if (r.date < planStartDate) return -1;

  // Distance check: must be at least 75% of prescribed OR within 1.5km for short workouts
  const minDist = Math.max(0.5, Math.min(w.distance * 0.75, w.distance - 1.5));
  const maxDist = Math.max(w.distance * 1.6, w.distance + 4);
  if (r.distance < minDist || r.distance > maxDist) return -1;

  // Date window: prefer ±2 days of scheduledDate (up to ±3 days)
  let dateScore = 0;
  if (scheduledDate) {
    const diff = Math.abs(dayDiff(r.date, scheduledDate));
    if (diff > 3) return -1;
    dateScore = (4 - diff) * 15; // 60, 45, 30, 15
  } else {
    dateScore = 20;
  }

  // Type affinity
  let typeScore = 0;
  if (r.type === w.type) typeScore = 30;
  else if (
    (w.type === 'Leve' && r.type === 'Treino') ||
    (w.type === 'Treino' && r.type === 'Leve') ||
    (w.type === 'Ritmo' && r.type === 'Treino')
  ) {
    typeScore = 15;
  }

  // Distance closeness
  const ratioDiff = Math.abs(r.distance - w.distance) / Math.max(1, w.distance);
  const distScore = Math.max(0, Math.round((1 - ratioDiff) * 25));

  return dateScore + typeScore + distScore;
}

export function evaluatePlanSync(
  plan: TrainingPlan | null,
  runs: Run[],
  todayIso: string
): PlanSyncSummary | null {
  if (!plan || !Array.isArray(plan.workouts) || plan.workouts.length === 0) return null;

  const isMultiWeek =
    plan.workouts.some(w => /(?:sem|semana)\s*[2-9]/i.test(w.day)) ||
    /mensal/i.test(plan.title || '');

  // Backward-compatibility for older plans saved without createdAt:
  // Anchor to today so nothing gets falsely marked overdue retroactively.
  const planStartDate =
    plan.createdAt && /^\d{4}-\d{2}-\d{2}$/.test(plan.createdAt)
      ? plan.createdAt
      : todayIso;

  const runsById = new Map<string, Run>();
  runs.forEach(r => runsById.set(r.id, r));

  const usedRunIds = new Set<string>();
  const resolved = plan.workouts.map((workout, index) => {
    const workoutId = getWorkoutStableId(workout, index);
    const scheduledDate = resolveScheduledDate(workout.day, planStartDate, isMultiWeek);
    return { index, workoutId, workout, scheduledDate };
  });

  // Pass 1: exact links (linkedRunId or run.planWorkoutId)
  const matchedByIndex = new Map<number, { run: Run; source: 'linked' }>();
  for (const entry of resolved) {
    if (entry.workout.completed === false || entry.workout.skipped) continue;
    let linked: Run | undefined;
    if (entry.workout.linkedRunId && runsById.has(entry.workout.linkedRunId)) {
      linked = runsById.get(entry.workout.linkedRunId);
    } else {
      linked = runs.find(r => r.planWorkoutId === entry.workoutId && !usedRunIds.has(r.id));
    }
    if (linked && !usedRunIds.has(linked.id)) {
      usedRunIds.add(linked.id);
      matchedByIndex.set(entry.index, { run: linked, source: 'linked' });
    }
  }

  // Pass 2: smart auto-match for remaining workouts without manual override
  const candidatePairs: Array<{ index: number; run: Run; score: number }> = [];
  for (const entry of resolved) {
    if (matchedByIndex.has(entry.index)) continue;
    if (entry.workout.completed === true || entry.workout.completed === false || entry.workout.skipped) {
      continue;
    }
    for (const r of runs) {
      if (usedRunIds.has(r.id)) continue;
      const score = scoreAutoMatch(entry.workout, entry.scheduledDate, r, planStartDate);
      if (score >= 0) {
        candidatePairs.push({ index: entry.index, run: r, score });
      }
    }
  }
  candidatePairs.sort((a, b) => b.score - a.score);

  const autoMatchedByIndex = new Map<number, { run: Run; source: 'auto' }>();
  for (const pair of candidatePairs) {
    if (autoMatchedByIndex.has(pair.index) || usedRunIds.has(pair.run.id)) continue;
    usedRunIds.add(pair.run.id);
    autoMatchedByIndex.set(pair.index, { run: pair.run, source: 'auto' });
  }

  // Build final synced items
  const items: SyncedWorkoutItem[] = resolved.map(entry => {
    const scheduledDateBr = entry.scheduledDate ? toShortBr(entry.scheduledDate) : null;
    const exactMatch = matchedByIndex.get(entry.index);
    const autoMatch = autoMatchedByIndex.get(entry.index);

    if (entry.workout.skipped) {
      return {
        ...entry,
        scheduledDateBr,
        status: 'skipped',
        completionSource: null,
        matchedRun: null,
      };
    }

    if (entry.workout.completed === true) {
      const doneOnDifferentDay = Boolean(
        exactMatch?.run && entry.scheduledDate && exactMatch.run.date !== entry.scheduledDate
      );
      return {
        ...entry,
        scheduledDateBr,
        status: 'completed',
        completionSource: exactMatch ? 'linked' : 'manual',
        matchedRun: exactMatch?.run || null,
        doneOnDifferentDay,
      };
    }

    if (entry.workout.completed !== false && (exactMatch || autoMatch)) {
      const m = exactMatch || autoMatch!;
      const doneOnDifferentDay = Boolean(
        m.run && entry.scheduledDate && m.run.date !== entry.scheduledDate
      );
      return {
        ...entry,
        scheduledDateBr,
        status: 'completed',
        completionSource: m.source,
        matchedRun: m.run,
        doneOnDifferentDay,
      };
    }

    // Pending workout: check date status
    if (entry.scheduledDate) {
      if (entry.scheduledDate === todayIso) {
        return {
          ...entry,
          scheduledDateBr,
          status: 'today',
          completionSource: null,
          matchedRun: null,
        };
      }
      if (entry.scheduledDate < todayIso && entry.scheduledDate >= planStartDate) {
        return {
          ...entry,
          scheduledDateBr,
          status: 'overdue',
          completionSource: null,
          matchedRun: null,
        };
      }
    }

    return {
      ...entry,
      scheduledDateBr,
      status: 'upcoming',
      completionSource: null,
      matchedRun: null,
    };
  });

  const extraRuns: ExtraPlanRun[] = runs
    .filter(r => !usedRunIds.has(r.id) && r.date >= planStartDate)
    .sort((a, b) => {
      if (b.date !== a.date) return b.date.localeCompare(a.date);
      return (b.startTime || '').localeCompare(a.startTime || '');
    })
    .map(run => {
      const parsed = parseIsoLocal(run.date);
      return {
        run,
        dateBr: toShortBr(run.date),
        weekdayShort: WEEKDAY_SHORT[parsed.getDay()] || '',
      };
    });

  const plannedDoneKm = Number(
    items.reduce((sum, i) => sum + (i.matchedRun ? i.matchedRun.distance : 0), 0).toFixed(2)
  );
  const extraKm = Number(
    extraRuns.reduce((sum, e) => sum + (e.run.distance || 0), 0).toFixed(2)
  );
  const totalDoneKm = Number((plannedDoneKm + extraKm).toFixed(2));

  const completedCount = items.filter(i => i.status === 'completed').length;
  const skippedCount = items.filter(i => i.status === 'skipped').length;
  const overdueItems = items.filter(i => i.status === 'overdue');
  const todayItem = items.find(i => i.status === 'today') || null;
  const activeTotal = Math.max(0, items.length - skippedCount);
  const progressPct = activeTotal > 0 ? Math.round((completedCount / activeTotal) * 100) : 0;

  return {
    items,
    extraRuns,
    extraKm,
    plannedDoneKm,
    totalDoneKm,
    completedCount,
    skippedCount,
    overdueCount: overdueItems.length,
    todayItem,
    overdueItems,
    activeTotal,
    progressPct,
    planStartDate,
  };
}
