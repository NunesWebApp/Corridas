/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import i18n from '../i18n';

export type MotivationIcon = 'sparkles' | 'flame' | 'trophy' | 'strava';

export interface WorkoutMotivationMessage {
  title: string;
  message: string;
  icon: MotivationIcon;
}

interface RawMotivationItem {
  title: string;
  message: string;
}

interface RawStravaSyncItem {
  title_one: string;
  title_other: string;
  message_one: string;
  message_other: string;
}

function pickRandom<T>(items: T[]): T {
  return items[Math.floor(Math.random() * items.length)];
}

function interpolateCount(template: string, count: number): string {
  return template.replace(/\{\{\s*count\s*\}\}/g, String(count));
}

export function getRandomWorkoutMessage(
  type?: string,
  count?: number
): WorkoutMotivationMessage {
  const normalized = (type || '').trim().toLowerCase();

  if (
    normalized.includes('strava') ||
    normalized === 'sync' ||
    normalized === 'sincronização strava'
  ) {
    const safeCount = Math.max(1, Math.round(count ?? 1));
    const list = i18n.t('motivation.stravaSync', {
      returnObjects: true,
    }) as RawStravaSyncItem[];
    if (Array.isArray(list) && list.length > 0) {
      const chosen = pickRandom(list);
      const isOne = safeCount === 1;
      return {
        title: interpolateCount(isOne ? chosen.title_one : chosen.title_other, safeCount),
        message: interpolateCount(isOne ? chosen.message_one : chosen.message_other, safeCount),
        icon: 'strava',
      };
    }
    return {
      title: safeCount === 1 ? 'Strava sync complete!' : `${safeCount} Strava activities synced!`,
      message: 'Your runs are updated.',
      icon: 'strava',
    };
  }

  let key = 'motivation.easyRun';
  let icon: MotivationIcon = 'sparkles';

  if (normalized === 'prova') {
    key = 'motivation.race';
    icon = 'trophy';
  } else if (normalized === 'longão' || normalized === 'longao' || normalized === 'trail') {
    key = 'motivation.longRun';
    icon = 'flame';
  } else if (normalized === 'intervalado' || normalized === 'ritmo') {
    key = 'motivation.intervalTempo';
    icon = 'flame';
  }

  const list = i18n.t(key, { returnObjects: true }) as RawMotivationItem[];
  if (Array.isArray(list) && list.length > 0) {
    const chosen = pickRandom(list);
    return { title: chosen.title, message: chosen.message, icon };
  }

  return { title: 'Workout logged!', message: 'Keep up the great consistency!', icon };
}
