/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { auth, hasFirebaseGoogleProvider, hasFirebasePasswordProvider } from '../lib/firebase';
import { isValidCPF, unformatCPF } from './cpf';

export const ATHLETE_META_STORAGE_KEY = 'corridas_de_rua_athlete_meta_v1';
export const ATHLETE_EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export type AthleteAuthMethod = 'email' | 'local' | 'strava' | 'google';

export interface AthleteMeta {
  name: string;          // Nome ou apelido exibido no feed (máx. 30 caracteres)
  fullName?: string;     // Nome completo (máx. 80 caracteres, privado)
  birthDate?: string;    // Data de nascimento (YYYY-MM-DD, privado)
  cpf?: string;          // CPF somente dígitos (privado)
  email?: string;        // E-mail do atleta (privado; opcional para cadastro direto no app)
  hasPassword?: boolean; // Indica se o atleta já definiu senha (nunca armazena a senha em texto puro)
  authMethod?: AthleteAuthMethod;
  showOnShareCard: boolean;
}

export function getDefaultAthleteMeta(): AthleteMeta {
  return {
    name: '',
    fullName: '',
    birthDate: '',
    cpf: '',
    email: '',
    hasPassword: false,
    authMethod: undefined,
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
    const validAuthMethod: AthleteAuthMethod | undefined =
      parsed.authMethod === 'email' ||
      parsed.authMethod === 'local' ||
      parsed.authMethod === 'strava' ||
      parsed.authMethod === 'google'
        ? parsed.authMethod
        : undefined;
    return {
      name: typeof parsed.name === 'string' ? parsed.name.trim().slice(0, 30) : '',
      fullName: typeof parsed.fullName === 'string' ? parsed.fullName.trim().slice(0, 80) : '',
      birthDate: typeof parsed.birthDate === 'string' ? parsed.birthDate.trim().slice(0, 10) : '',
      cpf: typeof parsed.cpf === 'string' ? unformatCPF(parsed.cpf) : '',
      email: typeof parsed.email === 'string' ? parsed.email.trim().toLowerCase().slice(0, 160) : '',
      hasPassword: Boolean(parsed.hasPassword),
      authMethod: validAuthMethod,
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
      name: meta.name.trim().slice(0, 30),
      fullName: (meta.fullName || '').trim().slice(0, 80),
      birthDate: (meta.birthDate || '').trim().slice(0, 10),
      cpf: meta.cpf ? unformatCPF(meta.cpf) : '',
      email: (meta.email || '').trim().toLowerCase().slice(0, 160),
      hasPassword: Boolean(meta.hasPassword || hasFirebasePasswordProvider()),
      authMethod: meta.authMethod,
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
  provider?: 'firebase' | 'strava' | 'local';
  hasPassword?: boolean;
  requirePasswordReset?: boolean;
}> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { authenticated: false };
  }
  try {
    const res = await sessionProfileFetch('/api/profile', { method: 'GET' });
    if (!res.ok) return { authenticated: false };
    const data = (await res.json()) as {
      authenticated?: boolean;
      provider?: 'firebase' | 'strava' | 'local';
      hasPassword?: boolean;
      requirePasswordReset?: boolean;
    };
    return {
      authenticated: data.authenticated !== false,
      provider: data.provider,
      hasPassword: Boolean(data.hasPassword || hasFirebasePasswordProvider()),
      requirePasswordReset: Boolean(data.requirePasswordReset),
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
    const data = (await res.json()) as {
      provider?: 'firebase' | 'strava' | 'local';
      hasPassword?: boolean;
      profile?: Partial<AthleteMeta>;
    };
    if (!data?.profile) return null;
    const authMethod: AthleteAuthMethod | undefined =
      data.provider === 'local'
        ? 'local'
        : data.provider === 'strava'
          ? 'strava'
          : data.provider === 'firebase'
            ? 'email'
            : undefined;
    return {
      name: typeof data.profile.name === 'string' ? data.profile.name.trim().slice(0, 30) : '',
      fullName:
        typeof data.profile.fullName === 'string' ? data.profile.fullName.trim().slice(0, 80) : '',
      birthDate:
        typeof data.profile.birthDate === 'string' ? data.profile.birthDate.trim().slice(0, 10) : '',
      cpf: typeof data.profile.cpf === 'string' ? unformatCPF(data.profile.cpf) : '',
      email:
        typeof data.profile.email === 'string'
          ? data.profile.email.trim().toLowerCase().slice(0, 160)
          : '',
      hasPassword: Boolean(data.hasPassword || hasFirebasePasswordProvider()),
      authMethod,
    };
  } catch {
    return null;
  }
}

export const ATHLETE_META_PENDING_SYNC_KEY = 'corridas_de_rua_athlete_meta_pending_sync_v1';

export function isAthleteProfileComplete(meta: AthleteMeta): boolean {
  const cleanCpf = unformatCPF(meta.cpf || '');
  const cleanEmail = (meta.email || '').trim().toLowerCase();
  const hasValidBirthDate = /^\d{4}-\d{2}-\d{2}$/.test((meta.birthDate || '').trim());
  const hasAuthCredential = Boolean(
    meta.hasPassword ||
      hasFirebasePasswordProvider() ||
      hasFirebaseGoogleProvider() ||
      meta.authMethod === 'google' ||
      meta.authMethod === 'strava'
  );
  const isEmailOk =
    meta.authMethod === 'local'
      ? cleanEmail.length === 0 || ATHLETE_EMAIL_REGEX.test(cleanEmail)
      : ATHLETE_EMAIL_REGEX.test(cleanEmail);

  return Boolean(
    meta.name.trim().length > 0 &&
      (meta.fullName || '').trim().length > 0 &&
      hasValidBirthDate &&
      isValidCPF(cleanCpf) &&
      isEmailOk &&
      hasAuthCredential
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
        name: meta.name.trim().slice(0, 30),
        fullName: (meta.fullName || '').trim().slice(0, 80),
        birthDate: (meta.birthDate || '').trim().slice(0, 10),
        cpf: meta.cpf ? unformatCPF(meta.cpf) : '',
        email: (meta.email || '').trim().toLowerCase().slice(0, 160),
      }),
    });
    if (res.status === 401) {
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

export type DirectAuthResult =
  | {
      ok: true;
      userId: string;
      requirePasswordReset?: boolean;
      profile: {
        name: string;
        fullName: string;
        birthDate: string;
        cpf: string;
        email: string;
      };
    }
  | { ok: false; status: number; code?: string; error: string };

export async function registerDirectAppAccount(payload: {
  name: string;
  fullName: string;
  birthDate: string;
  cpf: string;
  password: string;
  email?: string;
}): Promise<DirectAuthResult> {
  try {
    const res = await sessionProfileFetch('/api/auth/direct/register', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'fetch',
      },
      body: JSON.stringify({
        name: payload.name.trim().slice(0, 30),
        fullName: payload.fullName.trim().slice(0, 80),
        birthDate: payload.birthDate.trim().slice(0, 10),
        cpf: unformatCPF(payload.cpf),
        password: payload.password,
        email: (payload.email || '').trim().toLowerCase().slice(0, 160),
      }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      userId?: string;
      error?: string;
      code?: string;
      profile?: {
        name?: string;
        fullName?: string;
        birthDate?: string;
        cpf?: string;
        email?: string;
      };
    };
    if (!res.ok || !data.userId) {
      return {
        ok: false,
        status: res.status,
        code: data.code,
        error: data.error || 'Não foi possível concluir o cadastro direto no app.',
      };
    }
    setPendingAthleteProfileSync(false);
    return {
      ok: true,
      userId: data.userId,
      profile: {
        name: data.profile?.name || payload.name.trim().slice(0, 30),
        fullName: data.profile?.fullName || payload.fullName.trim().slice(0, 80),
        birthDate: data.profile?.birthDate || payload.birthDate.trim().slice(0, 10),
        cpf: unformatCPF(data.profile?.cpf || payload.cpf),
        email: data.profile?.email || '',
      },
    };
  } catch {
    return {
      ok: false,
      status: 0,
      error: 'Sem conexão com o servidor. Verifique sua internet e tente novamente.',
    };
  }
}

export async function loginDirectAppAccount(payload: {
  cpf?: string;
  email?: string;
  password: string;
}): Promise<DirectAuthResult> {
  try {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'fetch',
      },
      body: JSON.stringify({
        ...(payload.cpf ? { cpf: unformatCPF(payload.cpf) } : {}),
        ...(payload.email ? { email: payload.email.trim().toLowerCase() } : {}),
        password: payload.password,
      }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      userId?: string;
      requirePasswordReset?: boolean;
      error?: string;
      code?: string;
      profile?: {
        name?: string;
        fullName?: string;
        birthDate?: string;
        cpf?: string;
        email?: string;
      };
    };
    if (!res.ok || !data.userId) {
      return {
        ok: false,
        status: res.status,
        code: data.code,
        error: data.error || 'Credenciais incorretas.',
      };
    }
    setPendingAthleteProfileSync(false);
    return {
      ok: true,
      userId: data.userId,
      requirePasswordReset: Boolean(data.requirePasswordReset),
      profile: {
        name: data.profile?.name || '',
        fullName: data.profile?.fullName || '',
        birthDate: data.profile?.birthDate || '',
        cpf: unformatCPF(data.profile?.cpf || payload.cpf || ''),
        email: data.profile?.email || payload.email || '',
      },
    };
  } catch {
    return {
      ok: false,
      status: 0,
      error: 'Sem conexão com o servidor. Verifique sua internet e tente novamente.',
    };
  }
}

export async function requestNativeForgotPassword(email: string): Promise<{
  ok: boolean;
  message?: string;
  error?: string;
}> {
  try {
    const res = await fetch('/api/auth/forgot-password', {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'fetch',
      },
      body: JSON.stringify({ email: email.trim().toLowerCase() }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      message?: string;
      error?: string;
    };
    if (!res.ok) {
      return {
        ok: false,
        error: data.error || 'Não foi possível solicitar a recuperação de senha.',
      };
    }
    return {
      ok: true,
      message:
        data.message ||
        'Se o e-mail informado estiver cadastrado, enviamos uma senha temporária válida por 20 minutos.',
    };
  } catch {
    return {
      ok: false,
      error: 'Sem conexão com o servidor. Verifique sua internet e tente novamente.',
    };
  }
}

export async function changeNativePassword(newPassword: string): Promise<{
  ok: boolean;
  error?: string;
}> {
  try {
    const res = await sessionProfileFetch('/api/auth/change-password', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'fetch',
      },
      body: JSON.stringify({ newPassword }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      error?: string;
    };
    if (!res.ok || !data.ok) {
      return {
        ok: false,
        error: data.error || 'Não foi possível salvar sua nova senha.',
      };
    }
    return { ok: true };
  } catch {
    return {
      ok: false,
      error: 'Sem conexão com o servidor. Tente novamente.',
    };
  }
}

export async function logoutDirectAppAccount(): Promise<void> {
  try {
    await fetch('/api/auth/direct/logout', {
      method: 'POST',
      credentials: 'include',
      headers: { 'X-Requested-With': 'fetch' },
    });
  } catch {
    // Ignore network errors on logout
  }
}
