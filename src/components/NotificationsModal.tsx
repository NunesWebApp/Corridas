/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Bell,
  BellOff,
  BellRing,
  Calendar,
  CheckCircle2,
  Footprints,
  Info,
  Loader2,
  Send,
  Sparkles,
  Target,
  X,
  AlertTriangle,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { isSoundEnabled, playSound, setSoundEnabled } from '../utils/audio';
import { detectPlatform, isStandalonePWA } from '../utils/offlineSync';
import {
  checkAndFireOfflineNotifications,
  evaluateOfflineAlerts,
  getExistingPushSubscription,
  getNotificationPermission,
  getVapidPublicKey,
  isNotificationSupported,
  isPushSupported,
  loadNotificationPrefs,
  saveNotificationPrefs,
  sendServerTestPush,
  subscribeToWebPush,
  unsubscribeFromWebPush,
  type NotificationPrefs,
} from '../utils/notifications';

interface NotificationsModalProps {
  onClose: () => void;
  onPrefsChange?: (prefs: NotificationPrefs) => void;
}

export default function NotificationsModal({
  onClose,
  onPrefsChange,
}: NotificationsModalProps) {
  const { t } = useTranslation();
  const [prefs, setPrefs] = useState<NotificationPrefs>(() => loadNotificationPrefs());
  const [permission, setPermission] = useState<NotificationPermission | 'unsupported'>(() =>
    getNotificationPermission()
  );
  const [pushSubscribed, setPushSubscribed] = useState(false);
  const [vapidConfigured, setVapidConfigured] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [checkingAlerts, setCheckingAlerts] = useState(false);
  const [testingPush, setTestingPush] = useState(false);
  const [soundEnabled, setSoundEnabledState] = useState<boolean>(() => isSoundEnabled());
  const [feedback, setFeedback] = useState<{
    tone: 'ok' | 'warn' | 'error';
    text: string;
  } | null>(null);

  const isIOS = detectPlatform() === 'ios';
  const isStandalone = isStandalonePWA();
  const notifSupported = isNotificationSupported();
  const pushSupported = isPushSupported();
  const pendingOfflineCount = evaluateOfflineAlerts(prefs, { forceGoalDayCheck: true }).length;

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const [vapid, sub] = await Promise.all([
        getVapidPublicKey(),
        getExistingPushSubscription(),
      ]);
      if (cancelled) return;
      setVapidConfigured(vapid.configured);
      setPushSubscribed(Boolean(sub));
      setPermission(getNotificationPermission());
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const persistPrefs = (next: NotificationPrefs) => {
    setPrefs(next);
    saveNotificationPrefs(next);
    onPrefsChange?.(next);
  };

  const handleToggleMaster = async () => {
    setFeedback(null);
    if (!prefs.enabled) {
      setBusy(true);
      try {
        const result = await subscribeToWebPush();
        setPermission(result.permission);
        setPushSubscribed(result.subscribed);
        if (result.vapidConfigured !== undefined) {
          setVapidConfigured(result.vapidConfigured);
        }
        if (result.ok) {
          const next = { ...prefs, enabled: true };
          persistPrefs(next);
          setFeedback({
            tone: result.subscribed ? 'ok' : 'warn',
            text: result.message || t('notifications.msgEnabled'),
          });
        } else {
          setFeedback({
            tone: 'error',
            text: result.message || t('notifications.msgEnableError'),
          });
        }
      } finally {
        setBusy(false);
      }
    } else {
      setBusy(true);
      try {
        await unsubscribeFromWebPush();
        setPushSubscribed(false);
        persistPrefs({ ...prefs, enabled: false });
        setFeedback({ tone: 'ok', text: t('notifications.msgDisabled') });
      } finally {
        setBusy(false);
      }
    }
  };

  const handleTogglePref = async (key: keyof Omit<NotificationPrefs, 'enabled'>) => {
    setFeedback(null);
    const nextValue = !prefs[key];
    const next = { ...prefs, [key]: nextValue };
    persistPrefs(next);

    if (key === 'onlinePush' && prefs.enabled) {
      setBusy(true);
      try {
        if (nextValue) {
          const res = await subscribeToWebPush();
          setPushSubscribed(res.subscribed);
          if (res.message) setFeedback({ tone: res.subscribed ? 'ok' : 'warn', text: res.message });
        } else {
          await unsubscribeFromWebPush();
          setPushSubscribed(false);
        }
      } finally {
        setBusy(false);
      }
    }
  };

  const handleCheckOfflineNow = async () => {
    setFeedback(null);
    if (permission !== 'granted') {
      setFeedback({
        tone: 'warn',
        text: t('notifications.msgEnableFirst'),
      });
      return;
    }
    setCheckingAlerts(true);
    try {
      const fired = await checkAndFireOfflineNotifications({
        ignoreDedupe: true,
        forceGoalDayCheck: true,
      });
      if (fired.length > 0) {
        playSound('notification_alert');
        setFeedback({
          tone: 'ok',
          text: t('notifications.msgFired', { count: fired.length }),
        });
      } else {
        setFeedback({
          tone: 'ok',
          text: t('notifications.msgAllClear'),
        });
      }
    } finally {
      setCheckingAlerts(false);
    }
  };

  const handleTestPush = async () => {
    setFeedback(null);
    setTestingPush(true);
    try {
      const res = await sendServerTestPush();
      setFeedback({ tone: res.ok ? 'ok' : 'error', text: res.message });
    } finally {
      setTestingPush(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/50 backdrop-blur-xs p-0 sm:p-4 animate-in fade-in"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl border border-slate-200/80 overflow-hidden max-h-[90vh] flex flex-col"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className={`w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 ${
                prefs.enabled && permission === 'granted'
                  ? 'bg-emerald-50 text-emerald-600'
                  : 'bg-blue-50 text-blue-600'
              }`}
            >
              {prefs.enabled && permission === 'granted' ? (
                <BellRing className="w-5 h-5" />
              ) : (
                <Bell className="w-5 h-5" />
              )}
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-extrabold text-slate-900 truncate">
                {t('notifications.title')}
              </h2>
              <p className="text-[11px] text-slate-500">
                {t('notifications.subtitle')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('notifications.closeAria')}
            className="p-2 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-xl transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4 overflow-y-auto">
          {/* iOS standalone guidance */}
          {isIOS && !isStandalone && (
            <div className="rounded-2xl bg-amber-50 border border-amber-200 p-3 flex items-start gap-2.5 text-[11px] text-amber-900">
              <Info className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <p>
                {t('notifications.iosHintBefore')}{' '}
                <strong>{t('notifications.iosHintStrong')}</strong>{' '}
                {t('notifications.iosHintAfter')}
              </p>
            </div>
          )}

          {/* Browser denied / unsupported warning */}
          {!notifSupported ? (
            <div className="rounded-2xl bg-rose-50 border border-rose-200 p-3 flex items-start gap-2.5 text-[11px] text-rose-800">
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <p>{t('notifications.unsupported')}</p>
            </div>
          ) : permission === 'denied' ? (
            <div className="rounded-2xl bg-rose-50 border border-rose-200 p-3 flex items-start gap-2.5 text-[11px] text-rose-800">
              <BellOff className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <p>{t('notifications.denied')}</p>
            </div>
          ) : null}

          {/* Master toggle card */}
          <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-extrabold text-slate-900">
                {prefs.enabled && permission === 'granted'
                  ? t('notifications.masterOnTitle')
                  : t('notifications.masterOffTitle')}
              </p>
              <p className="text-[11px] text-slate-500 mt-0.5">
                {prefs.enabled && permission === 'granted'
                  ? pushSubscribed
                    ? t('notifications.masterOnPush')
                    : t('notifications.masterOnLocal')
                  : t('notifications.masterOffDesc')}
              </p>
            </div>
            <button
              type="button"
              disabled={busy || !notifSupported}
              onClick={() => void handleToggleMaster()}
              className={`shrink-0 px-3.5 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-50 ${
                prefs.enabled && permission === 'granted'
                  ? 'bg-slate-200 hover:bg-slate-300 text-slate-800'
                  : 'bg-blue-600 hover:bg-blue-700 text-white shadow-sm shadow-blue-600/20'
              }`}
            >
              {busy ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : prefs.enabled && permission === 'granted' ? (
                <BellOff className="w-3.5 h-3.5" />
              ) : (
                <Bell className="w-3.5 h-3.5" />
              )}
              <span>{prefs.enabled && permission === 'granted' ? t('notifications.disableBtn') : t('notifications.enableBtn')}</span>
            </button>
          </div>

          {/* Individual alert preferences */}
          <div className="space-y-2">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400 px-1">
              {t('notifications.offlineGroup')}
            </p>

            <button
              type="button"
              onClick={() => void handleTogglePref('workoutOfDay')}
              className="w-full rounded-2xl border border-slate-200/90 bg-white hover:bg-slate-50 p-3 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <Calendar className="w-4 h-4 text-blue-600 shrink-0" />
                <div className="min-w-0">
                  <p className="text-xs font-bold text-slate-800">{t('notifications.workoutTitle')}</p>
                  <p className="text-[10px] text-slate-500">
                    {t('notifications.workoutDesc')}
                  </p>
                </div>
              </div>
              <span
                className={`w-9 h-5 rounded-full p-0.5 transition-colors shrink-0 flex items-center ${
                  prefs.workoutOfDay ? 'bg-blue-600 justify-end' : 'bg-slate-200 justify-start'
                }`}
              >
                <span className="w-4 h-4 rounded-full bg-white shadow-xs" />
              </span>
            </button>

            <button
              type="button"
              onClick={() => void handleTogglePref('shoeWear')}
              className="w-full rounded-2xl border border-slate-200/90 bg-white hover:bg-slate-50 p-3 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <Footprints className="w-4 h-4 text-amber-600 shrink-0" />
                <div className="min-w-0">
                  <p className="text-xs font-bold text-slate-800">{t('notifications.shoeTitle')}</p>
                  <p className="text-[10px] text-slate-500">
                    {t('notifications.shoeDesc')}
                  </p>
                </div>
              </div>
              <span
                className={`w-9 h-5 rounded-full p-0.5 transition-colors shrink-0 flex items-center ${
                  prefs.shoeWear ? 'bg-blue-600 justify-end' : 'bg-slate-200 justify-start'
                }`}
              >
                <span className="w-4 h-4 rounded-full bg-white shadow-xs" />
              </span>
            </button>

            <button
              type="button"
              onClick={() => void handleTogglePref('weeklyGoal')}
              className="w-full rounded-2xl border border-slate-200/90 bg-white hover:bg-slate-50 p-3 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <Target className="w-4 h-4 text-emerald-600 shrink-0" />
                <div className="min-w-0">
                  <p className="text-xs font-bold text-slate-800">{t('notifications.goalTitle')}</p>
                  <p className="text-[10px] text-slate-500">
                    {t('notifications.goalDesc')}
                  </p>
                </div>
              </div>
              <span
                className={`w-9 h-5 rounded-full p-0.5 transition-colors shrink-0 flex items-center ${
                  prefs.weeklyGoal ? 'bg-blue-600 justify-end' : 'bg-slate-200 justify-start'
                }`}
              >
                <span className="w-4 h-4 rounded-full bg-white shadow-xs" />
              </span>
            </button>

            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400 px-1 pt-2">
              {t('notifications.onlineGroup')}
            </p>

            <button
              type="button"
              onClick={() => void handleTogglePref('onlinePush')}
              className="w-full rounded-2xl border border-slate-200/90 bg-white hover:bg-slate-50 p-3 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <Sparkles className="w-4 h-4 text-indigo-600 shrink-0" />
                <div className="min-w-0">
                  <p className="text-xs font-bold text-slate-800">{t('notifications.onlineTitle')}</p>
                  <p className="text-[10px] text-slate-500">
                    {t('notifications.onlineDesc')}
                  </p>
                </div>
              </div>
              <span
                className={`w-9 h-5 rounded-full p-0.5 transition-colors shrink-0 flex items-center ${
                  prefs.onlinePush ? 'bg-blue-600 justify-end' : 'bg-slate-200 justify-start'
                }`}
              >
                <span className="w-4 h-4 rounded-full bg-white shadow-xs" />
              </span>
            </button>

            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400 px-1 pt-2">
              {t('notifications.audioGroup')}
            </p>

            <div className="w-full rounded-2xl border border-slate-200/90 bg-white p-3 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  const next = !soundEnabled;
                  setSoundEnabledState(next);
                  setSoundEnabled(next);
                  if (next) playSound('toast_motivation', { force: true });
                }}
                className="flex-1 flex items-center justify-between gap-3 text-left min-w-0 cursor-pointer"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  {soundEnabled ? (
                    <Volume2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  ) : (
                    <VolumeX className="w-4 h-4 text-slate-400 shrink-0" />
                  )}
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-slate-800">{t('notifications.audioTitle')}</p>
                    <p className="text-[10px] text-slate-500">
                      {t('notifications.audioDesc')}
                    </p>
                  </div>
                </div>
                <span
                  className={`w-9 h-5 rounded-full p-0.5 transition-colors shrink-0 flex items-center ${
                    soundEnabled ? 'bg-emerald-600 justify-end' : 'bg-slate-200 justify-start'
                  }`}
                >
                  <span className="w-4 h-4 rounded-full bg-white shadow-xs" />
                </span>
              </button>
              <button
                type="button"
                onClick={() => playSound('badge_unlocked', { force: true })}
                className="shrink-0 px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-[10px] font-bold transition-colors cursor-pointer"
              >
                {t('notifications.testBtn')}
              </button>
            </div>
          </div>

          {/* Feedback message */}
          {feedback && (
            <div
              className={`rounded-2xl border p-3 text-[11px] font-medium flex items-start gap-2 ${
                feedback.tone === 'ok'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : feedback.tone === 'warn'
                    ? 'bg-amber-50 border-amber-200 text-amber-800'
                    : 'bg-rose-50 border-rose-200 text-rose-800'
              }`}
            >
              {feedback.tone === 'ok' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              ) : (
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              )}
              <span>{feedback.text}</span>
            </div>
          )}

          {/* VAPID info note when server keys aren't configured yet */}
          {vapidConfigured === false && (
            <p className="text-[10px] text-slate-500 bg-slate-50 border border-slate-200/80 rounded-xl px-3 py-2 leading-relaxed">
              {t('notifications.vapidNoteBefore')} <code>VAPID_PUBLIC_KEY</code>{' '}
              {t('notifications.vapidNoteAnd')} <code>VAPID_PRIVATE_KEY</code>{' '}
              {t('notifications.vapidNoteAfter')}
            </p>
          )}

          {/* Action buttons */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
            <button
              type="button"
              disabled={checkingAlerts || permission !== 'granted'}
              onClick={() => void handleCheckOfflineNow()}
              className="w-full py-2.5 px-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-bold text-xs flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50 cursor-pointer"
            >
              {checkingAlerts ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <BellRing className="w-3.5 h-3.5 text-blue-600" />
              )}
              <span>
                {t('notifications.checkBtn', { count: pendingOfflineCount })}
              </span>
            </button>

            <button
              type="button"
              disabled={testingPush || !pushSupported || !pushSubscribed || !vapidConfigured}
              onClick={() => void handleTestPush()}
              className="w-full py-2.5 px-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs flex items-center justify-center gap-1.5 transition-colors disabled:opacity-40 cursor-pointer"
            >
              {testingPush ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Send className="w-3.5 h-3.5" />
              )}
              <span>{t('notifications.testPushBtn')}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
