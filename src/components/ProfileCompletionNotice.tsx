/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useState } from 'react';
import { AlertTriangle, ArrowRight, WifiOff, X } from 'lucide-react';
import { isAthleteProfileComplete, loadAthleteMeta } from '../utils/athleteProfile';

interface ProfileCompletionNoticeProps {
  onOpenProfileModal: () => void;
  isProfileComplete?: boolean;
}

export function ProfileCompletionNotice({
  onOpenProfileModal,
  isProfileComplete,
}: ProfileCompletionNoticeProps) {
  const [isDismissed, setIsDismissed] = useState(false);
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

  if (!isProfileIncomplete || isDismissed) return null;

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
