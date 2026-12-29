/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export const ATHLETE_META_STORAGE_KEY = 'corridas_de_rua_athlete_meta_v1';

export interface AthleteMeta {
  name: string;
  showOnShareCard: boolean;
}

export function getDefaultAthleteMeta(): AthleteMeta {
  return {
    name: '',
    showOnShareCard: true,
  };
}

export function loadAthleteMeta(): AthleteMeta {
  const defaults = getDefaultAthleteMeta();
  if (typeof window === 'undefined') return defaults;
  try {
    const raw = window.localStorage.getItem(ATHLETE_META_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<AthleteMeta>;
    return {
      name: typeof parsed.name === 'string' ? parsed.name.trim().slice(0, 40) : '',
      showOnShareCard: parsed.showOnShareCard !== false,
    };
  } catch {
    return defaults;
  }
}

export function saveAthleteMeta(meta: AthleteMeta): void {
  if (typeof window === 'undefined') return;
  try {
    const clean: AthleteMeta = {
      name: meta.name.trim().slice(0, 40),
      showOnShareCard: Boolean(meta.showOnShareCard),
    };
    window.localStorage.setItem(ATHLETE_META_STORAGE_KEY, JSON.stringify(clean));
  } catch {
    // Ignore storage quota errors
  }
}

export function getAthleteInitials(name?: string): string {
  const trimmed = (name || '').trim();
  if (!trimmed) return '';
  const parts = trimmed.split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}
