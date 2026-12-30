/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { auth } from '../lib/firebase';
import { unformatCPF } from './cpf';

export const ATHLETE_META_STORAGE_KEY = 'corridas_de_rua_athlete_meta_v1';

export interface AthleteMeta {
  name: string;          // Nome exibido no feed e no cartão de compartilhamento
  fullName?: string;     // Nome completo (privado)
  birthDate?: string;    // Data de nascimento (YYYY-MM-DD, privado)
  cpf?: string;          // CPF somente dígitos (privado)
  email?: string;        // E-mail do atleta (privado)
  showOnShareCard: boolean;
}

export function getDefaultAthleteMeta(): AthleteMeta {
  return {
    name: '',
    fullName: '',
    birthDate: '',
    cpf: '',
    email: '',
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
      fullName: typeof parsed.fullName === 'string' ? parsed.fullName.trim().slice(0, 120) : '',
      birthDate: typeof parsed.birthDate === 'string' ? parsed.birthDate.trim().slice(0, 10) : '',
      cpf: typeof parsed.cpf === 'string' ? unformatCPF(parsed.cpf) : '',
      email: typeof parsed.email === 'string' ? parsed.email.trim().toLowerCase().slice(0, 160) : '',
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
      fullName: (meta.fullName || '').trim().slice(0, 120),
      birthDate: (meta.birthDate || '').trim().slice(0, 10),
      cpf: meta.cpf ? unformatCPF(meta.cpf) : '',
      email: (meta.email || '').trim().toLowerCase().slice(0, 160),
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

async function sessionProfileFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  try {
    await auth.authStateReady();
    if (auth.currentUser) {
      const token = await auth.currentUser.getIdToken();
      headers.set('Authorization', `Bearer ${token}`);
    }
  } catch {
    // Fall back to Strava session cookie if Firebase Auth is not active
  }
  if (typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  return fetch(input, { ...init, headers, credentials: 'include' });
}

export async function checkRemoteProfileSession(): Promise<{
  authenticated: boolean;
  provider?: 'firebase' | 'strava';
}> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { authenticated: false };
  }
  try {
    const res = await sessionProfileFetch('/api/profile', { method: 'GET' });
    if (!res.ok) return { authenticated: false };
    const data = (await res.json()) as {
      authenticated?: boolean;
      provider?: 'firebase' | 'strava';
    };
    return {
      authenticated: data.authenticated !== false,
      provider: data.provider,
    };
  } catch {
    return { authenticated: false };
  }
}

export async function fetchRemoteAthleteProfile(): Promise<Partial<AthleteMeta> | null> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return null;
  try {
    const res = await sessionProfileFetch('/api/profile', { method: 'GET' });
    if (!res.ok) return null;
    const data = (await res.json()) as { profile?: Partial<AthleteMeta> };
    if (!data?.profile) return null;
    return {
      name: typeof data.profile.name === 'string' ? data.profile.name.trim().slice(0, 40) : '',
      fullName:
        typeof data.profile.fullName === 'string' ? data.profile.fullName.trim().slice(0, 120) : '',
      birthDate:
        typeof data.profile.birthDate === 'string' ? data.profile.birthDate.trim().slice(0, 10) : '',
      cpf: typeof data.profile.cpf === 'string' ? unformatCPF(data.profile.cpf) : '',
      email:
        typeof data.profile.email === 'string'
          ? data.profile.email.trim().toLowerCase().slice(0, 160)
          : '',
    };
  } catch {
    return null;
  }
}

export const ATHLETE_META_PENDING_SYNC_KEY = 'corridas_de_rua_athlete_meta_pending_sync_v1';

export function isAthleteProfileComplete(meta: AthleteMeta): boolean {
  return Boolean(
    meta.fullName?.trim() &&
      meta.cpf?.trim() &&
      meta.birthDate?.trim() &&
      meta.email?.trim()
  );
}

function setPendingAthleteProfileSync(pending: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    if (pending) {
      window.localStorage.setItem(ATHLETE_META_PENDING_SYNC_KEY, '1');
    } else {
      window.localStorage.removeItem(ATHLETE_META_PENDING_SYNC_KEY);
    }
  } catch {
    // Ignore storage quota errors
  }
}

export function hasPendingAthleteProfileSync(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(ATHLETE_META_PENDING_SYNC_KEY) === '1';
  } catch {
    return false;
  }
}

export type SaveRemoteProfileResult =
  | { ok: true; synced: boolean; requiresAuth?: boolean }
  | { ok: false; status: number; error: string };

export async function saveRemoteAthleteProfile(meta: AthleteMeta): Promise<SaveRemoteProfileResult> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    setPendingAthleteProfileSync(true);
    return { ok: true, synced: false };
  }
  try {
    const res = await sessionProfileFetch('/api/profile', {
      method: 'PUT',
      body: JSON.stringify({
        name: meta.name.trim().slice(0, 40),
        fullName: (meta.fullName || '').trim().slice(0, 120),
        birthDate: (meta.birthDate || '').trim().slice(0, 10),
        cpf: meta.cpf ? unformatCPF(meta.cpf) : '',
        email: (meta.email || '').trim().toLowerCase().slice(0, 160),
      }),
    });
    if (res.status === 401) {
      // User is neither signed into Google nor connected to Strava yet; keep local save and sync once signed in
      setPendingAthleteProfileSync(true);
      return { ok: true, synced: false, requiresAuth: true };
    }
    if (!res.ok) {
      let message = 'Não foi possível salvar os dados na sua conta.';
      try {
        const errBody = (await res.json()) as { error?: string };
        if (errBody?.error) message = errBody.error;
      } catch {
        // Use fallback message
      }
      return { ok: false, status: res.status, error: message };
    }
    setPendingAthleteProfileSync(false);
    return { ok: true, synced: true };
  } catch {
    // Allow local save even if offline; cloud will sync automatically when back online
    setPendingAthleteProfileSync(true);
    return { ok: true, synced: false };
  }
}

export async function syncPendingAthleteProfile(): Promise<boolean> {
  if (!hasPendingAthleteProfileSync()) return false;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;
  const localMeta = loadAthleteMeta();
  const result = await saveRemoteAthleteProfile(localMeta);
  return result.ok && result.synced;
}
