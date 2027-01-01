/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { AlertCircle, CheckCircle2, Cloud, LogOut, RefreshCw, User as UserIcon } from 'lucide-react';
import { auth, authFetch, logOut, signInWithGoogle } from '../lib/firebase';

export interface CloudSyncedRun {
  id: string;
  date: string;
  startTime?: string | null;
  distance: number;
  timeSeconds: number;
  paceSeconds: number;
  type: 'Treino' | 'Leve' | 'Longão' | 'Intervalado' | 'Ritmo' | 'Prova' | 'Trail';
  notes?: string | null;
  elevationGain?: number | null;
  temperature?: number | null;
  weather?: 'Sol' | 'Chuva' | 'Vento' | null;
  avgHr?: number | null;
  maxHr?: number | null;
  avgCadence?: number | null;
  maxCadence?: number | null;
  avgWatts?: number | null;
  gapPaceSeconds?: number | null;
  laps?: Array<{ distanceKm: number; timeSeconds: number; paceSeconds: number }> | null;
  warmup?: { distanceKm: number; timeSeconds: number } | null;
  cooldown?: { distanceKm: number; timeSeconds: number } | null;
  shoeId?: string | null;
  planWorkoutId?: string | null;
  stravaActivityId?: string | null;
  stravaUrl?: string | null;
  summaryPolyline?: string | null;
  source?: 'manual' | 'strava_file' | 'strava_api' | 'gps_live' | 'fit' | 'gpx' | 'tcx' | 'csv' | null;
}

interface CloudAccountCardProps {
  runs: CloudSyncedRun[];
  onMergeCloudRuns: (cloudRuns: CloudSyncedRun[]) => { added: number; updated: number };
}

export default function CloudAccountCard({ runs, onMergeCloudRuns }: CloudAccountCardProps) {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [cloudCount, setCloudCount] = useState<number | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const runsRef = useRef(runs);
  runsRef.current = runs;
  const onMergeRef = useRef(onMergeCloudRuns);
  onMergeRef.current = onMergeCloudRuns;

  const syncWithCloud = useCallback(async (showFeedback = false) => {
    setSyncing(true);
    if (showFeedback) setFeedback(null);
    try {
      const resp = await authFetch('/api/cloud-runs', {
        method: 'PUT',
        body: JSON.stringify({ runs: runsRef.current }),
      });
      const data = (await resp.json()) as { runs?: CloudSyncedRun[]; error?: string };
      if (!resp.ok) {
        if (showFeedback) {
          setFeedback({
            type: 'error',
            text: data.error || 'Não foi possível sincronizar suas corridas agora.',
          });
        }
        return;
      }
      if (Array.isArray(data.runs)) {
        setCloudCount(data.runs.length);
        const { added, updated } = onMergeRef.current(data.runs);
        if (showFeedback) {
          if (added > 0 || updated > 0) {
            setFeedback({
              type: 'success',
              text: `Sincronização concluída: ${added} nova(s) e ${updated} atualizada(s) na sua conta.`,
            });
          } else {
            setFeedback({
              type: 'success',
              text: `Tudo salvo na nuvem (${data.runs.length} corrida${data.runs.length === 1 ? '' : 's'}).`,
            });
          }
        }
      }
    } catch {
      if (showFeedback) {
        setFeedback({
          type: 'error',
          text: 'Erro de conexão ao sincronizar sua conta.',
        });
      }
    } finally {
      setSyncing(false);
    }
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (nextUser) {
        void syncWithCloud(false);
      } else {
        setCloudCount(null);
      }
    });
    return () => unsubscribe();
  }, [syncWithCloud]);

  const handleSignIn = async () => {
    setFeedback(null);
    setBusy(true);
    try {
      await signInWithGoogle();
      await syncWithCloud(true);
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (code !== 'auth/popup-closed-by-user' && code !== 'auth/cancelled-popup-request') {
        setFeedback({
          type: 'error',
          text: 'Não foi possível entrar com sua conta Google. Tente novamente.',
        });
      }
    } finally {
      setBusy(false);
    }
  };

  const handleSignOut = async () => {
    setFeedback(null);
    setBusy(true);
    try {
      await logOut();
      setFeedback({ type: 'success', text: 'Você saiu da sua conta Google.' });
    } catch {
      setFeedback({ type: 'error', text: 'Erro ao sair da conta.' });
    } finally {
      setBusy(false);
    }
  };

  if (!authReady) return null;

  return (
    <section className="bg-white rounded-3xl p-5 border border-slate-200/90 shadow-sm space-y-3.5">
      <div className="flex items-center space-x-2.5">
        <div className="w-9 h-9 rounded-xl bg-indigo-50 text-indigo-600 border border-indigo-100 flex items-center justify-center shrink-0">
          <Cloud className="w-4 h-4" />
        </div>
        <div className="min-w-0">
          <h2 className="text-sm font-extrabold text-slate-900 leading-tight">
            Conta Google &amp; Backup na Nuvem
          </h2>
          <p className="text-[11px] text-slate-500 leading-snug">
            Salve e recupere suas corridas em qualquer dispositivo.
          </p>
        </div>
      </div>

      {user ? (
        <div className="space-y-3">
          <div className="flex items-center gap-3 bg-slate-50 border border-slate-200/80 rounded-2xl p-3">
            {user.photoURL ? (
              <img
                src={user.photoURL}
                alt={user.displayName || 'Atleta'}
                className="w-10 h-10 rounded-full object-cover border border-slate-200 shrink-0"
              />
            ) : (
              <div className="w-10 h-10 rounded-full bg-indigo-100 text-indigo-600 flex items-center justify-center shrink-0">
                <UserIcon className="w-5 h-5" />
              </div>
            )}
            <div className="min-w-0 flex-1">
              <div className="text-xs font-extrabold text-slate-900 truncate">
                {user.displayName || user.email || 'Conta conectada'}
              </div>
              <div className="text-[10px] text-slate-500 truncate">
                {cloudCount !== null
                  ? `${cloudCount} corrida(s) sincronizada(s) na nuvem`
                  : user.email}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void syncWithCloud(true)}
              disabled={syncing || busy}
              className="flex-1 h-10 flex items-center justify-center space-x-2 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white px-4 rounded-xl text-xs font-bold transition-colors shadow-sm"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
              <span>{syncing ? 'Sincronizando...' : 'Sincronizar corridas'}</span>
            </button>
            <button
              type="button"
              onClick={handleSignOut}
              disabled={syncing || busy}
              className="h-10 flex items-center justify-center space-x-1.5 bg-white hover:bg-slate-50 disabled:opacity-60 text-slate-700 border border-slate-200 px-3.5 rounded-xl text-xs font-bold transition-colors"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sair</span>
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={handleSignIn}
          disabled={busy}
          className="w-full h-11 flex items-center justify-center space-x-2 bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white px-4 rounded-xl text-xs font-bold transition-colors shadow-sm"
        >
          <Cloud className="w-4 h-4" />
          <span>{busy ? 'Conectando...' : 'Entrar com Google'}</span>
        </button>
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
    </section>
  );
}
