/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, ArrowRight, CloudOff, WifiOff, X } from 'lucide-react';
import { isAthleteProfileComplete, loadAthleteMeta } from '../utils/athleteProfile';

interface ProfileCompletionNoticeProps {
  onOpenProfileModal: () => void;
  isProfileComplete?: boolean;
  isCloudAuthenticated?: boolean;
  cloudAuthChecked?: boolean;
}

export function ProfileCompletionNotice({
  onOpenProfileModal,
  isProfileComplete,
  isCloudAuthenticated,
  cloudAuthChecked = false,
}: ProfileCompletionNoticeProps) {
  const { t } = useTranslation();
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
  const needsCloudAccount =
    !isProfileIncomplete && cloudAuthChecked && isCloudAuthenticated === false;

  if ((!isProfileIncomplete && !needsCloudAccount) || isDismissed) return null;

  if (needsCloudAccount) {
    return (
      <div className="bg-[#101830] text-slate-100 rounded-3xl p-4 shadow-lg border border-blue-500/35 relative overflow-hidden transition-all animate-in fade-in">
        {!isOnline && (
          <div className="flex items-center gap-1.5 bg-white/10 text-amber-200 text-[10px] font-bold uppercase tracking-wider px-2.5 py-1 rounded-full w-fit mb-2.5">
            <WifiOff className="w-3 h-3 text-amber-300 shrink-0" />
            <span>{t('profile.noticeOffline')}</span>
          </div>
        )}

        <div className="flex items-start justify-between gap-3">
          <div className="flex gap-3 min-w-0">
            <div className="bg-blue-500/20 border border-blue-400/30 p-2.5 rounded-2xl shrink-0 self-start">
              <CloudOff className="w-5 h-5 text-blue-300" />
            </div>

            <div className="space-y-1 min-w-0">
              <h4 className="text-sm font-extrabold text-white leading-tight">
                {t('profile.noticeCloudTitle')}
              </h4>
              <p className="text-xs text-slate-300 leading-relaxed">
                {t('profile.noticeCloudBody')}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setIsDismissed(true)}
            className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-white/10 transition-colors cursor-pointer shrink-0"
            title={t('profile.noticeDismissAria')}
            aria-label={t('profile.noticeDismissAria')}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="mt-3 flex items-center justify-end">
          <button
            type="button"
            onClick={onOpenProfileModal}
            className="flex items-center gap-2 bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs px-4 py-2 rounded-2xl shadow-sm transition-all active:scale-95 cursor-pointer"
          >
            <span>{t('profile.noticeCloudCta')}</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="bg-[#101830] text-slate-100 rounded-3xl p-4 shadow-lg border border-amber-400/35 relative overflow-hidden transition-all animate-in fade-in">
      {!isOnline && (
        <div className="flex items-center gap-1.5 bg-white/10 text-amber-200 text-[10px] font-bold uppercase tracking-wider px-2.5 py-1 rounded-full w-fit mb-2.5">
          <WifiOff className="w-3 h-3 text-amber-300 shrink-0" />
          <span>{t('profile.noticeOffline')}</span>
        </div>
      )}

      <div className="flex items-start justify-between gap-3">
        <div className="flex gap-3 min-w-0">
          <div className="bg-amber-400/15 border border-amber-400/35 p-2.5 rounded-2xl shrink-0 self-start">
            <AlertTriangle className="w-5 h-5 text-amber-400" />
          </div>

          <div className="space-y-1 min-w-0">
            <h4 className="text-sm font-extrabold text-white leading-tight">
              {t('profile.noticeTitle')}
            </h4>
            <p className="text-xs text-slate-200 leading-relaxed">
              {t('profile.noticeBody')}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setIsDismissed(true)}
          className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-white/10 transition-colors cursor-pointer shrink-0"
          title={t('profile.noticeDismissAria')}
          aria-label={t('profile.noticeDismissAria')}
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="mt-3 flex items-center justify-end">
        <button
          type="button"
          onClick={onOpenProfileModal}
          className="flex items-center gap-2 bg-amber-400 hover:bg-amber-300 text-[#101830] font-extrabold text-xs px-4 py-2 rounded-2xl shadow-sm transition-all active:scale-95 cursor-pointer"
        >
          <span>{t('profile.noticeCta')}</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}

export default ProfileCompletionNotice;
