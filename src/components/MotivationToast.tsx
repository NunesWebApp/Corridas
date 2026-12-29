/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Sparkles, Flame, Trophy, Activity, X } from 'lucide-react';
import { playSound } from '../utils/audio';

export interface ToastPayload {
  title: string;
  message: string;
  icon?: string;
}

interface MotivationToastProps {
  toast: ToastPayload | null;
  onClose: () => void;
  durationMs?: number;
}

const STYLE_BY_ICON: Record<
  string,
  { container: string; iconWrap: string; titleColor: string }
> = {
  strava: {
    container: 'border-[#FC5200]/30 bg-white/95 shadow-orange-900/15',
    iconWrap: 'bg-[#FC5200] text-white',
    titleColor: 'text-[#FC5200]',
  },
  trophy: {
    container: 'border-amber-200 bg-white/95 shadow-amber-900/15',
    iconWrap: 'bg-amber-500 text-white',
    titleColor: 'text-amber-700',
  },
  flame: {
    container: 'border-emerald-200 bg-white/95 shadow-emerald-900/15',
    iconWrap: 'bg-emerald-600 text-white',
    titleColor: 'text-emerald-700',
  },
  sparkles: {
    container: 'border-blue-200 bg-white/95 shadow-blue-900/15',
    iconWrap: 'bg-blue-600 text-white',
    titleColor: 'text-blue-700',
  },
};

export default function MotivationToast({
  toast,
  onClose,
  durationMs = 4500,
}: MotivationToastProps) {
  const { t } = useTranslation();
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  // Each new toast object reference resets the auto-dismiss timer and plays a subtle chime.
  useEffect(() => {
    if (!toast) return;
    playSound('toast_motivation');
    const timer = window.setTimeout(() => {
      onCloseRef.current();
    }, durationMs);
    return () => window.clearTimeout(timer);
  }, [toast, durationMs]);

  if (!toast) return null;

  const iconKey = toast.icon && STYLE_BY_ICON[toast.icon] ? toast.icon : 'sparkles';
  const theme = STYLE_BY_ICON[iconKey];

  const renderIcon = () => {
    if (iconKey === 'strava') return <Activity className="w-4 h-4" />;
    if (iconKey === 'trophy') return <Trophy className="w-4 h-4" />;
    if (iconKey === 'flame') return <Flame className="w-4 h-4" />;
    return <Sparkles className="w-4 h-4" />;
  };

  return (
    <div
      role="status"
      aria-live="polite"
      className={`fixed top-4 left-1/2 -translate-x-1/2 z-50 w-[92%] max-w-md rounded-2xl border backdrop-blur-md shadow-xl p-3.5 flex items-start gap-3 animate-in fade-in slide-in-from-top-4 duration-300 ${theme.container}`}
    >
      <div
        className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 shadow-xs ${theme.iconWrap}`}
      >
        {renderIcon()}
      </div>

      <div className="min-w-0 flex-1 pt-0.5">
        <p className={`text-xs font-extrabold leading-tight ${theme.titleColor}`}>
          {toast.title}
        </p>
        <p className="text-[11px] font-medium text-slate-600 leading-snug mt-0.5">
          {toast.message}
        </p>
      </div>

      <button
        type="button"
        onClick={onClose}
        aria-label={t('motivation.closeLabel')}
        className="p-1 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors shrink-0"
      >
        <X className="w-4 h-4" />
      </button>
    </div>
  );
}
