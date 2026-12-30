/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useState } from 'react';
import { AlertTriangle, ArrowRight, CloudOff, Loader2, LogIn, WifiOff, X } from 'lucide-react';
import { isAthleteProfileComplete, loadAthleteMeta } from '../utils/athleteProfile';

interface ProfileCompletionNoticeProps {
  onOpenProfileModal: () => void;
  isProfileComplete?: boolean;
  isCloudAuthenticated?: boolean;
  cloudAuthChecked?: boolean;
  onQuickGoogleSignIn?: () => Promise<void>;
}

export function ProfileCompletionNotice({
  onOpenProfileModal,
  isProfileComplete,
  isCloudAuthenticated,
  cloudAuthChecked = false,
  onQuickGoogleSignIn,
}: ProfileCompletionNoticeProps) {
  const [isDismissed, setIsDismissed] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const [isOnline, setIsOnline] = useState(() =>
    typeof window !== 'undefined' ? navigator.onLine : true
  );
  const [localIncomplete, setLocalIncomplete] = useState(() =>
    typeof window !== 'undefined' ? !isAthleteProfileComplete(loadAthleteMeta()) : false
  );

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    const handleStorage = () => {
      setLocalIncomplete(!isAthleteProfileComplete(loadAthleteMeta()));
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    window.addEventListener('storage', handleStorage);

    setLocalIncomplete(!isAthleteProfileComplete(loadAthleteMeta()));

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('storage', handleStorage);
    };
  }, []);

  const isProfileIncomplete =
    typeof isProfileComplete === 'boolean' ? !isProfileComplete : localIncomplete;
  const needsCloudAccount =
    !isProfileIncomplete && cloudAuthChecked && isCloudAuthenticated === false;

  if ((!isProfileIncomplete && !needsCloudAccount) || isDismissed) return null;

  const handleSignInClick = async () => {
    if (!onQuickGoogleSignIn || signingIn) return;
    setSigningIn(true);
    try {
      await onQuickGoogleSignIn();
    } finally {
      setSigningIn(false);
    }
  };

  if (needsCloudAccount) {
    return (
      <div className="bg-gradient-to-r from-blue-600 via-indigo-600 to-blue-700 text-white rounded-3xl p-4 shadow-lg relative overflow-hidden transition-all animate-in fade-in">
        {!isOnline && (
          <div className="flex items-center gap-1.5 bg-black/20 text-blue-100 text-[10px] font-bold uppercase tracking-wider px-2.5 py-1 rounded-full w-fit mb-2.5 backdrop-blur-xs">
            <WifiOff className="w-3 h-3 text-blue-200 shrink-0" />
            <span>Modo Offline — Sincronização pendente</span>
          </div>
        )}

        <div className="flex items-start justify-between gap-3">
          <div className="flex gap-3 min-w-0">
            <div className="bg-white/20 p-2.5 rounded-2xl shrink-0 backdrop-blur-xs self-start">
              <CloudOff className="w-5 h-5 text-white" />
            </div>

            <div className="space-y-1 min-w-0">
              <h4 className="text-sm font-bold leading-tight">
                Seu perfil ainda está salvo só neste aparelho
              </h4>
              <p className="text-xs text-blue-50 leading-relaxed">
                Para que outros atletas encontrem você na busca e para adicionar amigos no feed, entre com sua conta Google ou conecte o Strava.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setIsDismissed(true)}
            className="text-white/75 hover:text-white p-1 rounded-lg hover:bg-white/10 transition-colors cursor-pointer shrink-0"
            title="Fechar aviso"
            aria-label="Fechar aviso"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="mt-3 flex items-center justify-end gap-2">
          {onQuickGoogleSignIn ? (
            <button
              type="button"
              disabled={signingIn || !isOnline}
              onClick={() => void handleSignInClick()}
              className="flex items-center gap-2 bg-white text-blue-700 hover:bg-blue-50 disabled:opacity-60 font-bold text-xs px-4 py-2 rounded-2xl shadow-sm transition-all active:scale-95 cursor-pointer"
            >
              {signingIn ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <LogIn className="w-3.5 h-3.5" />
              )}
              <span>Entrar com Google e Publicar Perfil</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onOpenProfileModal}
              className="flex items-center gap-2 bg-white text-blue-700 hover:bg-blue-50 font-bold text-xs px-4 py-2 rounded-2xl shadow-sm transition-all active:scale-95 cursor-pointer"
            >
              <span>Abrir Perfil</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="bg-gradient-to-r from-amber-500 via-orange-500 to-amber-600 text-white rounded-3xl p-4 shadow-lg relative overflow-hidden transition-all animate-in fade-in">
      {/* Indicador de Status Offline */}
      {!isOnline && (
        <div className="flex items-center gap-1.5 bg-black/20 text-amber-100 text-[10px] font-bold uppercase tracking-wider px-2.5 py-1 rounded-full w-fit mb-2.5 backdrop-blur-xs">
          <WifiOff className="w-3 h-3 text-amber-200 shrink-0" />
          <span>Modo Offline — Salvo no dispositivo e sincronizado ao reconectar</span>
        </div>
      )}

      <div className="flex items-start justify-between gap-3">
        <div className="flex gap-3 min-w-0">
          <div className="bg-white/20 p-2.5 rounded-2xl shrink-0 backdrop-blur-xs self-start">
            <AlertTriangle className="w-5 h-5 text-white" />
          </div>

          <div className="space-y-1 min-w-0">
            <h4 className="text-sm font-bold leading-tight">
              Complete seu perfil para interagir no feed!
            </h4>
            <p className="text-xs text-amber-50 leading-relaxed">
              Para adicionar amigos, receber curtidas e aparecer no feed da comunidade, cadastre seu Nome Completo, CPF, Data de Nascimento e E-mail.
            </p>
          </div>
        </div>

        {/* Botão Fechar Temporariamente */}
        <button
          type="button"
          onClick={() => setIsDismissed(true)}
          className="text-white/75 hover:text-white p-1 rounded-lg hover:bg-white/10 transition-colors cursor-pointer shrink-0"
          title="Fechar aviso"
          aria-label="Fechar aviso"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Ação Principal */}
      <div className="mt-3 flex items-center justify-end">
        <button
          type="button"
          onClick={onOpenProfileModal}
          className="flex items-center gap-2 bg-white text-orange-600 hover:bg-amber-50 font-bold text-xs px-4 py-2 rounded-2xl shadow-sm transition-all active:scale-95 cursor-pointer"
        >
          <span>Configurar Perfil Agora</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}

export default ProfileCompletionNotice;
