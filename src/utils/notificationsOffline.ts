/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { evaluatePlanSync } from './planSync';
import type { Run, TrainingPlan } from '../App';
import type { Shoe } from '../components/ShoeTrackerModal';

export const RUNS_STORAGE_KEY = 'corridas_de_rua_runs_v1';
export const PLAN_STORAGE_KEY = 'corridas_de_rua_plan_v1';
export const WEEKLY_GOAL_STORAGE_KEY = 'corridas_de_rua_weekly_goal_v1';
export const SHOES_STORAGE_KEY = 'corridas_de_rua_shoes_v1';
export const NOTIF_PREFS_KEY = 'corridas_de_rua_notif_prefs_v1';
export const NOTIF_SENT_KEY = 'corridas_de_rua_notif_sent_v1';

export interface NotificationPrefs {
  enabled: boolean;
  workoutOfDay: boolean;
  shoeWear: boolean;
  weeklyGoal: boolean;
  onlinePush: boolean;
}

export interface OfflineNotificationAlert {
  id: string;
  kind: 'workout' | 'shoe_80' | 'shoe_100' | 'weekly_goal';
  dedupeKey: string;
  title: string;
  body: string;
  tag: string;
  url: string;
}

export function getDefaultNotificationPrefs(): NotificationPrefs {
  return {
    enabled: false,
    workoutOfDay: true,
    shoeWear: true,
    weeklyGoal: true,
    onlinePush: true,
  };
}

export function loadNotificationPrefs(): NotificationPrefs {
  const defaults = getDefaultNotificationPrefs();
  if (typeof window === 'undefined') return defaults;
  try {
    const raw = window.localStorage.getItem(NOTIF_PREFS_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<NotificationPrefs>;
    return {
      enabled: Boolean(parsed.enabled),
      workoutOfDay: parsed.workoutOfDay !== false,
      shoeWear: parsed.shoeWear !== false,
      weeklyGoal: parsed.weeklyGoal !== false,
      onlinePush: parsed.onlinePush !== false,
    };
  } catch {
    return defaults;
  }
}

export function saveNotificationPrefs(prefs: NotificationPrefs): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(NOTIF_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota errors
  }
}

function loadSentDedupeMap(): Record<string, string> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(NOTIF_SENT_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, string>) : {};
  } catch {
    return {};
  }
}

function saveSentDedupeMap(map: Record<string, string>): void {
  if (typeof window === 'undefined') return;
  try {
    // Keep only the most recent 150 alert keys
    const entries = Object.entries(map);
    const trimmed = entries.length > 150 ? Object.fromEntries(entries.slice(-150)) : map;
    window.localStorage.setItem(NOTIF_SENT_KEY, JSON.stringify(trimmed));
  } catch {
    // Ignore storage quota errors
  }
}

function readJsonFromStorage<T>(key: string): T | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function formatLocalDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getCurrentMonday(date: Date): Date {
  const copy = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const day = copy.getDay();
  const diff = copy.getDate() - day + (day === 0 ? -6 : 1);
  copy.setDate(diff);
  copy.setHours(0, 0, 0, 0);
  return copy;
}

function formatKm(km: number): string {
  return km.toFixed(1).replace('.', ',');
}

/**
 * Evaluates all pending offline notification alerts from localStorage:
 * 1) Today's uncompleted workout from corridas_de_rua_plan_v1
 * 2) Running shoe mileage alerts at 80% and 100% of maxKm
 * 3) Weekly goal progress check on Fridays and Sundays
 */
export function evaluateOfflineAlerts(
  prefs: NotificationPrefs = loadNotificationPrefs(),
  options?: { forceGoalDayCheck?: boolean }
): OfflineNotificationAlert[] {
  if (typeof window === 'undefined') return [];

  const alerts: OfflineNotificationAlert[] = [];
  const now = new Date();
  const todayStr = formatLocalDateKey(now);
  const runs = readJsonFromStorage<Run[]>(RUNS_STORAGE_KEY) || [];
  const plan = readJsonFromStorage<TrainingPlan>(PLAN_STORAGE_KEY);
  const shoes = readJsonFromStorage<Shoe[]>(SHOES_STORAGE_KEY) || [];
  const weeklyGoalRaw = window.localStorage.getItem(WEEKLY_GOAL_STORAGE_KEY);
  const weeklyGoal = weeklyGoalRaw ? Number(weeklyGoalRaw) : 0;

  // 1) Lembrete de Treino do Dia
  if (prefs.workoutOfDay && plan && Array.isArray(plan.workouts) && plan.workouts.length > 0) {
    const sync = evaluatePlanSync(plan, runs, todayStr);
    const todayItem = sync?.todayItem;
    if (
      todayItem &&
      todayItem.status !== 'completed' &&
      todayItem.status !== 'skipped' &&
      todayItem.workout.completed !== true
    ) {
      const distText =
        typeof todayItem.workout.distance === 'number' && todayItem.workout.distance > 0
          ? `${formatKm(todayItem.workout.distance)} km`
          : '';
      const paceText = todayItem.workout.targetPace ? ` (${todayItem.workout.targetPace})` : '';
      alerts.push({
        id: `workout-${todayItem.workoutId}`,
        kind: 'workout',
        dedupeKey: `workout:${todayStr}:${todayItem.workoutId}`,
        title: `Treino de hoje: ${todayItem.workout.type}`,
        body: `Você tem ${distText || 'um treino'}${paceText} pendente na sua planilha do Treinador IA.`,
        tag: `corridas-workout-${todayStr}`,
        url: '/',
      });
    }
  }

  // 2) Desgaste de Tênis de Corrida (80% e 100%)
  if (prefs.shoeWear && Array.isArray(shoes) && shoes.length > 0) {
    const kmByShoe = new Map<string, number>();
    for (const r of runs) {
      if (!r || !r.shoeId || !Number.isFinite(Number(r.distance))) continue;
      kmByShoe.set(r.shoeId, (kmByShoe.get(r.shoeId) || 0) + Number(r.distance));
    }

    for (const shoe of shoes) {
      if (!shoe || !shoe.active || !Number.isFinite(shoe.maxKm) || shoe.maxKm <= 0) continue;
      const usedKm = kmByShoe.get(shoe.id) || 0;
      const ratio = usedKm / shoe.maxKm;
      const shoeLabel = shoe.nickname?.trim() || `${shoe.brand} ${shoe.name}`.trim();

      if (ratio >= 1.0) {
        alerts.push({
          id: `shoe-100-${shoe.id}`,
          kind: 'shoe_100',
          dedupeKey: `shoe:${shoe.id}:100`,
          title: `Hora de aposentar o tênis: ${shoeLabel}`,
          body: `Você já rodou ${formatKm(usedKm)} km de ${formatKm(shoe.maxKm)} km (${Math.round(ratio * 100)}%). Considere substituir para prevenir lesões.`,
          tag: `corridas-shoe-${shoe.id}`,
          url: '/',
        });
      } else if (ratio >= 0.8) {
        const remainingKm = Math.max(0, shoe.maxKm - usedKm);
        alerts.push({
          id: `shoe-80-${shoe.id}`,
          kind: 'shoe_80',
          dedupeKey: `shoe:${shoe.id}:80`,
          title: `Atenção ao desgaste: ${shoeLabel}`,
          body: `Seu tênis atingiu ${Math.round(ratio * 100)}% da vida útil (${formatKm(usedKm)} / ${formatKm(shoe.maxKm)} km). Restam cerca de ${formatKm(remainingKm)} km.`,
          tag: `corridas-shoe-${shoe.id}`,
          url: '/',
        });
      }
    }
  }

  // 3) Progresso da Meta Semanal (sexta-feira = 5 ou domingo = 0)
  const dayOfWeek = now.getDay();
  const isGoalCheckDay = dayOfWeek === 5 || dayOfWeek === 0 || Boolean(options?.forceGoalDayCheck);
  if (prefs.weeklyGoal && isGoalCheckDay && Number.isFinite(weeklyGoal) && weeklyGoal > 0) {
    const monday = getCurrentMonday(now);
    const mondayKey = formatLocalDateKey(monday);
    let weekKm = 0;
    for (const r of runs) {
      if (!r || typeof r.date !== 'string' || !Number.isFinite(Number(r.distance))) continue;
      const parts = r.date.split('-').map(Number);
      if (parts.length !== 3 || parts.some(Number.isNaN)) continue;
      const runDate = new Date(parts[0], parts[1] - 1, parts[2]);
      if (runDate >= monday && runDate <= now) {
        weekKm += Number(r.distance);
      }
    }

    if (weekKm < weeklyGoal) {
      const remaining = weeklyGoal - weekKm;
      const dayLabel = dayOfWeek === 0 ? 'Domingo' : dayOfWeek === 5 ? 'Sexta-feira' : 'Resumo da semana';
      alerts.push({
        id: `weekly-goal-${mondayKey}`,
        kind: 'weekly_goal',
        dedupeKey: `goal:${mondayKey}:${dayOfWeek}`,
        title: `${dayLabel}: meta semanal em ${Math.round((weekKm / weeklyGoal) * 100)}%`,
        body: `Você acumulou ${formatKm(weekKm)} km de ${formatKm(weeklyGoal)} km. Faltam ${formatKm(remaining)} km para bater sua meta!`,
        tag: `corridas-goal-${mondayKey}`,
        url: '/',
      });
    }
  }

  return alerts;
}

/**
 * Displays a local notification using the active Service Worker when available
 * (required for reliable PWA notifications on mobile), falling back to Notification API.
 */
export async function showLocalNotification(alert: {
  title: string;
  body: string;
  tag?: string;
  url?: string;
}): Promise<boolean> {
  if (typeof window === 'undefined' || !('Notification' in window)) return false;
  if (Notification.permission !== 'granted') return false;

  const options: NotificationOptions & { renotify?: boolean; vibrate?: number[] } = {
    body: alert.body,
    icon: '/icons/app-logo-192.png',
    badge: '/icons/favicon-32.png',
    tag: alert.tag || 'corridas-de-rua-local',
    renotify: true,
    vibrate: [100, 50, 100],
    data: { url: alert.url && alert.url.startsWith('/') ? alert.url : '/' },
  };

  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg && typeof reg.showNotification === 'function') {
        await reg.showNotification(alert.title, options);
        return true;
      }
    }
  } catch {
    // Fall back to window Notification constructor
  }

  try {
    new Notification(alert.title, {
      body: alert.body,
      icon: '/icons/app-logo-192.png',
      tag: options.tag,
    });
    return true;
  } catch {
    return false;
  }
}

/**
 * Checks offline triggers and fires any notification that has not been sent yet
 * (unless `ignoreDedupe` is true for manual "Verificar agora" checks).
 */
export async function checkAndFireOfflineNotifications(options?: {
  ignoreDedupe?: boolean;
  forceGoalDayCheck?: boolean;
}): Promise<OfflineNotificationAlert[]> {
  if (typeof window === 'undefined' || !('Notification' in window)) return [];
  const prefs = loadNotificationPrefs();
  if (!prefs.enabled && !options?.ignoreDedupe) return [];
  if (Notification.permission !== 'granted') return [];

  const candidates = evaluateOfflineAlerts(prefs, {
    forceGoalDayCheck: options?.forceGoalDayCheck,
  });
  if (candidates.length === 0) return [];

  const sentMap = loadSentDedupeMap();
  const fired: OfflineNotificationAlert[] = [];
  const todayIso = new Date().toISOString();

  for (const alert of candidates) {
    if (!options?.ignoreDedupe && sentMap[alert.dedupeKey]) continue;
    const shown = await showLocalNotification(alert);
    if (shown) {
      fired.push(alert);
      sentMap[alert.dedupeKey] = todayIso;
    }
  }

  if (fired.length > 0) {
    saveSentDedupeMap(sentMap);
  }

  return fired;
}
