/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { useTranslation } from 'react-i18next';
import {
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  LogOut,
  Activity,
  Settings2,
  UserCheck,
} from 'lucide-react';
import { auth } from '../lib/firebase';
import { trackEvent } from '../utils/analytics';

export interface SyncedStravaRun {
  id: string;
  stravaActivityId: string;
  stravaUrl: string;
  date: string;
  startTime?: string;
  distance: number;
  timeSeconds: number;
  paceSeconds: number;
  type: 'Treino' | 'Leve' | 'Longão' | 'Intervalado' | 'Ritmo' | 'Prova' | 'Trail';
  notes?: string;
  elevationGain?: number;
  avgHr?: number;
  maxHr?: number;
  avgCadence?: number;
  avgWatts?: number;
  summaryPolyline?: string;
  source: 'strava_api';
}

interface StravaAthlete {
  id: number;
  name: string;
  avatar?: string;
}

interface StravaStatusResponse {
  configured: boolean;
  missingConfig?: string[];
  authenticated?: boolean;
  connected: boolean;
  athlete?: StravaAthlete;
  lastSyncedAt?: string | null;
  syncedRunsCount?: number;
  redirectUri?: string;
  callbackDomain?: string;
  customCallbackDomain?: string | null;
}

interface StravaConnectCardProps {
  onSyncedRuns: (runs: SyncedStravaRun[]) => { added: number; updated: number };
  onAthleteLoaded?: (athlete: StravaAthlete | null) => void;
  onRequireAuth?: () => void;
  authRefreshSignal?: number;
}

async function stravaApiFetch(url: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  if (auth?.currentUser) {
    try {
      const token = await auth.currentUser.getIdToken();
      if (token) {
        headers.set('Authorization', `Bearer ${token}`);
      }
    } catch {
      // Fall back to HttpOnly DB session cookie
    }
  }
  return fetch(url, {
    ...init,
    headers,
    credentials: 'include',
  });
}

function StravaChevronIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="currentColor"
      className={className}
      aria-hidden="true"
    >
      <path d="M15.387 17.944l-2.089-4.116h-3.065L15.387 24l5.15-10.172h-3.066m-7.008-5.599l2.836 5.598h4.172L10.463 0l-7 13.828h4.169" />
    </svg>
  );
}

function formatLastSync(
  iso: string | null | undefined,
  locale: string,
  neverLabel: string,
  recentlyLabel: string
): string {
  if (!iso) return neverLabel;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return recentlyLabel;
  return date.toLocaleString(locale, {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export default function StravaConnectCard({
  onSyncedRuns,
  onAthleteLoaded,
  onRequireAuth,
  authRefreshSignal,
}: StravaConnectCardProps) {
  const { t, i18n } = useTranslation();
  const locale = i18n.resolvedLanguage || i18n.language || 'pt-BR';
  const [status, setStatus] = useState<StravaStatusResponse | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [connecting, setConnecting] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const popupRef = useRef<Window | null>(null);
  const popupTimerRef = useRef<number | null>(null);
  const onSyncedRunsRef = useRef(onSyncedRuns);
  onSyncedRunsRef.current = onSyncedRuns;
  const onAthleteLoadedRef = useRef(onAthleteLoaded);
  onAthleteLoadedRef.current = onAthleteLoaded;

  const loadActivitiesAndMerge = useCallback(async (showSummary = false) => {
    const resp = await stravaApiFetch('/api/strava/activities');
    if (!resp.ok) return;
    const data = (await resp.json()) as { runs?: SyncedStravaRun[] };
    if (Array.isArray(data.runs)) {
      const { added, updated } = onSyncedRunsRef.current(data.runs);
      if (showSummary) {
        if (added > 0 && updated > 0) {
          setFeedback({
            type: 'success',
            text: t('strava.syncedSummary', { added, updated }),
          });
        } else if (added > 0) {
          setFeedback({
            type: 'success',
            text: t('strava.syncedAddedOnly', { added }),
          });
        } else if (updated > 0) {
          setFeedback({
            type: 'success',
            text: t('strava.syncedManualDone', { added, updated }),
          });
        } else {
          setFeedback({
            type: 'success',
            text: t('strava.syncedUpToDate'),
          });
        }
      }
    }
  }, [t]);

  const fetchStatus = useCallback(async (pullRunsIfConnected = false) => {
    try {
      const resp = await stravaApiFetch('/api/strava/status');
      if (!resp.ok) {
        let errorMsg = t('strava.statusError');
        try {
          const errData = (await resp.json()) as { error?: string };
          if (errData?.error) errorMsg = errData.error;
        } catch {
          // Keep default message
        }
        setStatus(null);
        setFeedback({ type: 'error', text: errorMsg });
        return;
      }
      const data = (await resp.json()) as StravaStatusResponse;
      setStatus(data);
      onAthleteLoadedRef.current?.(data.connected && data.athlete ? data.athlete : null);
      if (data.connected) {
        await loadActivitiesAndMerge(pullRunsIfConnected);
      }
    } catch {
      setStatus(null);
      setFeedback({
        type: 'error',
        text: t('strava.noServerResponse'),
      });
    } finally {
      setLoadingStatus(false);
    }
  }, [loadActivitiesAndMerge, t]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const stravaQuery = params.get('strava');
    if (stravaQuery === 'connected') {
      params.delete('strava');
      const nextUrl = `${window.location.pathname}${params.toString() ? `?${params.toString()}` : ''}${window.location.hash}`;
      window.history.replaceState({}, '', nextUrl);
      trackEvent('strava_connected');
      void fetchStatus(true);
      return;
    }
    if (stravaQuery === 'error') {
      const reason = params.get('reason');
      params.delete('strava');
      params.delete('reason');
      const nextUrl = `${window.location.pathname}${params.toString() ? `?${params.toString()}` : ''}${window.location.hash}`;
      window.history.replaceState({}, '', nextUrl);
      const reasonMap: Record<string, string> = {
        denied: t('strava.deniedError'),
        state: t('strava.stateError'),
        config: t('strava.configError'),
        db: t('strava.dbError'),
        token: t('strava.tokenError'),
        auth: 'Entre no seu Perfil do Atleta antes de conectar sua conta Strava.',
        conflict:
          'Esta conta Strava já está vinculada a outro perfil no app. Desconecte-a da outra conta antes de vincular aqui.',
      };
      setFeedback({
        type: 'error',
        text: (reason && reasonMap[reason]) || t('strava.genericError'),
      });
    }
    void fetchStatus(false);
  }, [fetchStatus, t]);

  // Refresh Strava connection status whenever native Firebase/App auth changes
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, () => {
      void fetchStatus(false);
    });
    return () => unsubscribe();
  }, [fetchStatus]);

  useEffect(() => {
    if (typeof authRefreshSignal === 'number' && authRefreshSignal > 0) {
      void fetchStatus(false);
    }
  }, [authRefreshSignal, fetchStatus]);

  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      if (!popupRef.current || event.source !== popupRef.current) return;
      const type = event.data?.type;
      if (type === 'STRAVA_OAUTH_SUCCESS') {
        if (popupTimerRef.current) {
          window.clearInterval(popupTimerRef.current);
          popupTimerRef.current = null;
        }
        popupRef.current = null;
        setConnecting(false);
        trackEvent('strava_connected');
        void fetchStatus(true);
      } else if (type === 'STRAVA_OAUTH_ERROR') {
        if (popupTimerRef.current) {
          window.clearInterval(popupTimerRef.current);
          popupTimerRef.current = null;
        }
        popupRef.current = null;
        setConnecting(false);
        setFeedback({
          type: 'error',
          text: typeof event.data?.error === 'string' && event.data.error
            ? event.data.error
            : t('strava.canceledOrInvalid'),
        });
      }
    };

    window.addEventListener('message', handleMessage);
    return () => {
      window.removeEventListener('message', handleMessage);
      if (popupTimerRef.current) {
        window.clearInterval(popupTimerRef.current);
      }
    };
  }, [fetchStatus]);

  const handleConnect = async () => {
    setFeedback(null);
    setConnecting(true);

    const isInIframe = (() => {
      try {
        return window.self !== window.top;
      } catch {
        return true;
      }
    })();
    const isMobileOrStandalone =
      /iphone|ipad|ipod|android/i.test(navigator.userAgent) ||
      window.matchMedia('(display-mode: standalone)').matches;

    try {
      // Always initiate via authenticated fetch so native userId (Firebase Bearer OR DB cookie) is bound into oauth_states
      const resp = await stravaApiFetch('/api/strava/connect');
      const data = (await resp.json()) as { url?: string; error?: string; code?: string };
      if (!resp.ok || !data.url) {
        if (resp.status === 401 && data.code === 'AUTH_REQUIRED') {
          setStatus((prev) => (prev ? { ...prev, authenticated: false } : prev));
        }
        setFeedback({
          type: 'error',
          text: data.error || t('strava.connectError'),
        });
        setConnecting(false);
        return;
      }

      // On mobile browsers and standalone PWAs (outside iframe), navigate directly to Strava's authorize URL
      if (!isInIframe && isMobileOrStandalone) {
        window.location.href = data.url;
        return;
      }

      const popup = window.open(
        data.url,
        'strava_oauth',
        'width=520,height=680'
      );

      if (!popup) {
        window.location.href = data.url;
        return;
      }

      popupRef.current = popup;
      popupTimerRef.current = window.setInterval(() => {
        if (popup.closed) {
          if (popupTimerRef.current) {
            window.clearInterval(popupTimerRef.current);
            popupTimerRef.current = null;
          }
          popupRef.current = null;
          setConnecting(false);
          void fetchStatus(true);
        }
      }, 600);
    } catch {
      setFeedback({
        type: 'error',
        text: t('strava.networkConnectError'),
      });
      setConnecting(false);
    }
  };

  const handleManualSync = async () => {
    setFeedback(null);
    setSyncing(true);
    try {
      const resp = await stravaApiFetch('/api/strava/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });
      const data = (await resp.json()) as {
        runs?: SyncedStravaRun[];
        lastSyncedAt?: string;
        error?: string;
      };
      if (!resp.ok) {
        setFeedback({
          type: 'error',
          text: data.error || t('strava.syncError'),
        });
        return;
      }
      if (Array.isArray(data.runs)) {
        const { added, updated } = onSyncedRunsRef.current(data.runs);
        setStatus(prev =>
          prev
            ? {
                ...prev,
                lastSyncedAt: data.lastSyncedAt || new Date().toISOString(),
                syncedRunsCount: data.runs?.length ?? prev.syncedRunsCount,
              }
            : prev
        );
        setFeedback({
          type: 'success',
          text:
            added > 0 || updated > 0
              ? t('strava.syncedManualDone', { added, updated })
              : t('strava.syncedNone'),
        });
        trackEvent('strava_synced', { added_count: added });
      }
    } catch {
      setFeedback({
        type: 'error',
        text: t('strava.networkSyncError'),
      });
    } finally {
      setSyncing(false);
    }
  };

  const handleDisconnect = async () => {
    setFeedback(null);
    setDisconnecting(true);
    try {
      const resp = await stravaApiFetch('/api/strava/disconnect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });
      if (!resp.ok) {
        setFeedback({
          type: 'error',
          text: t('strava.disconnectError'),
        });
        return;
      }
      setConfirmDisconnect(false);
      onAthleteLoadedRef.current?.(null);
      setStatus(prev =>
        prev
          ? {
              ...prev,
              connected: false,
              athlete: undefined,
              lastSyncedAt: null,
              syncedRunsCount: 0,
            }
          : prev
      );
      setFeedback({
        type: 'success',
        text: 'Strava desconectado. Seu perfil de atleta e suas corridas continuam salvos normalmente no app.',
      });
      trackEvent('strava_disconnected');
    } catch {
      setFeedback({
        type: 'error',
        text: t('strava.networkDisconnectError'),
      });
    } finally {
      setDisconnecting(false);
    }
  };

  if (loadingStatus) {
    return (
      <section className="bg-white rounded-3xl p-5 border border-orange-200/80 shadow-sm">
        <div className="flex items-center space-x-2 text-xs text-slate-400">
          <RefreshCw className="w-3.5 h-3.5 animate-spin text-[#FC4C02]" />
          <span>{t('strava.checking')}</span>
        </div>
      </section>
    );
  }

  return (
    <section className="bg-white rounded-3xl p-5 border border-orange-200 shadow-sm space-y-3.5">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center space-x-2.5 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-[#FC4C02]/10 text-[#FC4C02] border border-[#FC4C02]/25 flex items-center justify-center shrink-0">
            <StravaChevronIcon className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h2 className="text-sm font-extrabold text-slate-900 leading-tight">
              {t('strava.title')}
            </h2>
            <p className="text-[11px] text-slate-500 leading-snug">
              {t('strava.subtitle')}
            </p>
          </div>
        </div>
      </div>

      {status && !status.configured ? (
        <div className="bg-amber-50/90 border border-amber-200 rounded-2xl p-3 space-y-1.5 text-[11px] text-amber-900">
          <div className="flex items-center space-x-1.5 font-bold">
            <Settings2 className="w-3.5 h-3.5 shrink-0" />
            <span>{t('strava.serverPending')}</span>
          </div>
          <p className="leading-relaxed text-amber-800">
            {t('strava.serverPendingBody')}{' '}
            <strong className="font-mono text-[10px]">
              {(status.missingConfig || ['STRAVA_CLIENT_ID', 'STRAVA_CLIENT_SECRET']).join(', ')}
            </strong>.
          </p>
          {status.callbackDomain && (
            <p className="text-[10px] text-amber-800 break-all">
              Authorization Callback Domain (Strava):{' '}
              <strong className="font-mono">{status.callbackDomain}</strong>
            </p>
          )}
          {status.redirectUri && (
            <p className="text-[10px] text-amber-700 break-all">
              Callback OAuth: <span className="font-mono">{status.redirectUri}</span>
            </p>
          )}
        </div>
      ) : status?.connected && status.athlete ? (
        <div className="space-y-3">
          <div className="flex items-center gap-3 bg-orange-50/70 border border-orange-100 rounded-2xl p-3">
            {status.athlete.avatar ? (
              <img
                src={status.athlete.avatar}
                alt={status.athlete.name}
                className="w-10 h-10 rounded-full object-cover border border-orange-200 shrink-0"
              />
            ) : (
              <div className="w-10 h-10 rounded-full bg-[#FC4C02]/15 text-[#FC4C02] flex items-center justify-center shrink-0">
                <Activity className="w-5 h-5" />
              </div>
            )}
            <div className="min-w-0 flex-1">
              <div className="text-[10px] font-bold uppercase tracking-wide text-[#FC4C02]">
                Conectado no Strava como
              </div>
              <div className="text-xs font-extrabold text-slate-900 truncate">
                {status.athlete.name}
              </div>
              <div className="text-[10px] text-slate-500">
                {t('strava.runsInCloud', {
                  count: status.syncedRunsCount ?? 0,
                  date: formatLastSync(
                    status.lastSyncedAt,
                    locale,
                    t('strava.neverSynced'),
                    t('strava.recently')
                  ),
                })}
              </div>
            </div>
          </div>
          <p className="text-[10.5px] text-slate-500 leading-snug">
            Sincronização apenas de corridas. Seu nome, foto e dados do Perfil do Atleta no app continuam independentes.
          </p>

          <div className="space-y-2">
            <button
              type="button"
              onClick={handleManualSync}
              disabled={syncing || disconnecting}
              className="w-full h-11 flex items-center justify-center space-x-2 bg-[#FC4C02] hover:bg-[#e34402] disabled:opacity-60 text-white px-4 rounded-xl text-xs font-bold transition-colors shadow-sm"
            >
              <RefreshCw className={`w-4 h-4 ${syncing ? 'animate-spin' : ''}`} />
              <span>{syncing ? t('strava.syncing') : t('strava.syncBtn')}</span>
            </button>

            {!confirmDisconnect ? (
              <button
                type="button"
                onClick={() => setConfirmDisconnect(true)}
                disabled={syncing || disconnecting}
                className="w-full h-10 flex items-center justify-center space-x-1.5 bg-white hover:bg-rose-50 disabled:opacity-60 text-rose-700 border border-rose-200 px-3.5 rounded-xl text-xs font-bold transition-colors"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>{t('strava.disconnectBtn')}</span>
              </button>
            ) : (
              <div className="bg-rose-50 border border-rose-200 rounded-xl p-2.5 space-y-2">
                <p className="text-[11px] font-medium text-rose-900 leading-snug">
                  {t('strava.disconnectConfirmText')}
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleDisconnect}
                    disabled={disconnecting}
                    className="flex-1 bg-rose-600 hover:bg-rose-700 disabled:opacity-60 text-white py-2 px-3 rounded-lg text-xs font-bold transition-colors"
                  >
                    {disconnecting ? t('strava.revoking') : t('strava.disconnectConfirmBtn')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDisconnect(false)}
                    disabled={disconnecting}
                    className="bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 py-2 px-3 rounded-lg text-xs font-bold transition-colors"
                  >
                    {t('strava.cancel')}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      ) : status && status.authenticated === false ? (
        <div className="space-y-2.5">
          <div className="bg-slate-50 border border-slate-200/90 rounded-2xl p-3 space-y-1">
            <p className="text-xs font-extrabold text-slate-900">
              Entre no seu Perfil do Atleta primeiro
            </p>
            <p className="text-[11px] text-slate-600 leading-snug">
              Faça login com Google, E-mail ou Direto no App antes de vincular o Strava. Assim o Strava sincroniza apenas suas corridas, sem alterar seu nome, foto ou dados cadastrais no app.
            </p>
          </div>
          {onRequireAuth && (
            <button
              type="button"
              onClick={onRequireAuth}
              className="w-full h-11 flex items-center justify-center space-x-2 bg-[#101830] hover:bg-[#192447] text-amber-300 px-4 rounded-xl text-xs font-extrabold transition-colors shadow-sm cursor-pointer"
            >
              <UserCheck className="w-4 h-4 shrink-0" />
              <span>Entrar / Criar Perfil do Atleta</span>
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-2.5">
          {status?.redirectUri && (() => {
            try {
              const redirectOrigin = new URL(status.redirectUri).origin;
              const currentHost = window.location.hostname;
              const customDomain = status.customCallbackDomain;
              if (redirectOrigin !== window.location.origin) {
                return (
                  <div className="bg-amber-50 border border-amber-200 rounded-xl p-2.5 text-[11px] text-amber-900 space-y-1">
                    <p className="font-bold">Domínio de callback diferente do endereço atual</p>
                    <p className="leading-snug text-amber-800">
                      O servidor está configurado para{' '}
                      <span className="font-mono font-semibold">{status.callbackDomain || redirectOrigin}</span>,
                      mas você abriu o app em{' '}
                      <span className="font-mono font-semibold">{currentHost}</span>.
                      Abra o app no seu domínio oficial ou ajuste o campo{' '}
                      <strong>Authorization Callback Domain</strong> no Strava para o mesmo domínio.
                    </p>
                  </div>
                );
              }
              if (customDomain && customDomain !== currentHost) {
                return (
                  <div className="bg-blue-50 border border-blue-200 rounded-xl p-2.5 text-[11px] text-blue-900 space-y-1">
                    <p className="font-bold">Atenção ao domínio do Strava no Preview</p>
                    <p className="leading-snug text-blue-800">
                      O Strava aceita apenas 1 domínio por vez em <strong>Authorization Callback Domain</strong>.
                      Se lá estiver <span className="font-mono font-semibold">{customDomain}</span>, abra o app em{' '}
                      <span className="font-mono font-semibold">https://{customDomain}</span> para conectar — ou ajuste
                      temporariamente no Strava para <span className="font-mono font-semibold">{currentHost}</span> ao testar no preview.
                    </p>
                  </div>
                );
              }
            } catch {
              return null;
            }
            return null;
          })()}
          <button
            type="button"
            onClick={handleConnect}
            disabled={connecting || !status}
            className="w-full h-12 flex items-center justify-center space-x-2.5 bg-[#FC4C02] hover:bg-[#e34402] disabled:opacity-60 text-white px-5 rounded-xl text-sm font-bold tracking-tight transition-colors shadow-sm cursor-pointer"
          >
            <StravaChevronIcon className="w-4 h-4 shrink-0" />
            <span>{connecting ? t('strava.openingStrava') : 'Connect with Strava'}</span>
          </button>
          <p className="text-[10px] text-slate-400 leading-relaxed">
            Integração opcional apenas para importar e sincronizar suas corridas. Seu perfil nativo e foto no app não são alterados pelo Strava.
          </p>
        </div>
      )}

      {feedback && (
        <div
          className={`text-xs px-3 py-2 rounded-xl border flex items-start space-x-2 ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
              : 'bg-rose-50 border-rose-200 text-rose-700'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Official Strava Brand Attribution */}
      <div className="flex items-center justify-end pt-2 border-t border-slate-100">
        <a
          href="https://www.strava.com"
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-500 hover:text-[#FC4C02]"
        >
          <StravaChevronIcon className="w-3 h-3 text-[#FC4C02]" />
          <span>Powered by</span>
          <span className="font-black text-[#FC4C02]">STRAVA</span>
        </a>
      </div>
    </section>
  );
}
