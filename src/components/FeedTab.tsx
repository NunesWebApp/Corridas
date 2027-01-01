/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { useTranslation } from 'react-i18next';
import { auth, signInWithGoogle } from '../lib/firebase';
import {
  Sparkles,
  Plus,
  Image as ImageIcon,
  Camera,
  X,
  MessageCircle,
  Send,
  Trash2,
  Share2,
  ListOrdered,
  Award,
  TrendingUp,
  Target,
  Mountain,
  Phone,
  Globe,
  User,
  Lightbulb,
  Check,
  ChevronRight,
  MapPin,
  Search,
  UserPlus,
  UserCheck,
  Eye,
  Lock,
  ShieldAlert,
  Bell,
  ArrowLeft,
  Users,
  Loader2,
  LogIn,
  RefreshCw,
} from 'lucide-react';
import type { Run, UserProfile } from '../App';
import { compressImageToDataUrl, type RunPhoto } from '../utils/photoStore';
import { getAthleteInitials } from '../utils/athleteProfile';
import { BADGE_DEFINITIONS } from './BadgesModal';
import type { SponsorItem } from '../data/sponsors';
import { trackSponsorMetric, type SponsorChannel } from '../utils/sponsorMetrics';
import {
  buildHybridFeedItems,
  decodePolylineToSvgPath,
  deleteRemoteComment,
  emptyReactions,
  fetchRemoteFeedInteractions,
  formatFeedDateLabel,
  formatFeedDistance,
  formatFeedPace,
  formatFeedTime,
  getFeedActorIdSync,
  isTrailRunForDisplay,
  loadCommunityPosts,
  loadFeedInteractions,
  saveCommunityPosts,
  saveFeedInteractions,
  sendRemoteComment,
  sendRemoteReaction,
  type CommunityPostRecord,
  type FeedComment,
  type FeedInteractionsMap,
  type FeedItem,
  type FeedReactionKey,
} from '../utils/feed';
import {
  fetchMyFeedViews,
  fetchMyFriends,
  fetchSocialNotifications,
  fetchUserPublicFeed,
  getFeedViews,
  getStoredFriends,
  markSocialNotificationsRead,
  searchPublicAthletes,
  subscribeSocialNotifications,
  toggleFriendRemote,
  type FeedViewerRecord,
  type PublicAthleteSummary,
  type RemoteAthleteFeed,
  type SocialNotificationRecord,
} from '../utils/social';

export interface FeedTabProps {
  runs: Run[];
  photosByRun: Record<string, RunPhoto[]>;
  userProfile: UserProfile;
  athleteName: string;
  athleteAvatarUrl?: string | null;
  isProfileComplete?: boolean;
  isCloudSessionActive?: boolean;
  monthlyGoal: number;
  weeklyGoal: number;
  monthKm: number;
  weekKm: number;
  monthElevation: number;
  unlockedBadges: Record<string, string>;
  onSelectRun: (run: Run) => void;
  onShareRun: (run: Run) => void;
  onGenerateWorkoutPlan?: (run: Run, focusMode: 'trail' | 'run') => void;
  onOpenBadges: () => void;
  onOpenProfile: () => void;
  onOpenAddRun: () => void;
  onOpenLightbox: (photos: RunPhoto[], index: number, title: string, runId?: string) => void;
}

type FeedFilter = 'all' | 'runs' | 'ai' | 'badges' | 'posts';

const REACTION_META: Array<{ key: FeedReactionKey; emoji: string; label: string }> = [
  { key: 'fire', emoji: '🔥', label: 'Fogo' },
  { key: 'lightning', emoji: '⚡', label: 'Canela' },
  { key: 'muscle', emoji: '💪', label: 'Força' },
  { key: 'run', emoji: '🏃', label: 'Bora!' },
];

const WORKOUT_BADGE_STYLES: Record<Run['type'], string> = {
  Prova: 'bg-amber-50 text-amber-800 border-amber-200',
  Intervalado: 'bg-rose-50 text-rose-700 border-rose-200',
  Longão: 'bg-blue-50 text-blue-700 border-blue-200',
  Ritmo: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  Leve: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  Treino: 'bg-slate-100 text-slate-700 border-slate-200',
  Trail: 'bg-emerald-100 text-emerald-900 border-emerald-300',
};

const POST_TAGS: Array<NonNullable<CommunityPostRecord['tag']>> = [
  'Treino',
  'Superação',
  'Dica',
  'Prova',
];

function AvatarCircle({
  avatarUrl,
  name,
  size = 'md',
  onClick,
}: {
  avatarUrl?: string | null;
  name: string;
  size?: 'sm' | 'md';
  onClick?: () => void;
}) {
  const { t } = useTranslation();
  const dim = size === 'sm' ? 'w-7 h-7 text-[10px]' : 'w-9 h-9 text-xs';
  const initials = getAthleteInitials(name);
  const content = avatarUrl ? (
    <img
      src={avatarUrl}
      alt={name}
      className={`${dim} rounded-full object-cover border border-slate-200 shrink-0`}
    />
  ) : initials && initials !== 'VA' ? (
    <span
      className={`${dim} rounded-full bg-gradient-to-br from-blue-600 to-indigo-600 text-white font-extrabold flex items-center justify-center shrink-0`}
    >
      {initials}
    </span>
  ) : (
    <span
      className={`${dim} rounded-full bg-slate-100 text-slate-500 border border-slate-200 flex items-center justify-center shrink-0`}
    >
      <User className={size === 'sm' ? 'w-3.5 h-3.5' : 'w-4 h-4'} />
    </span>
  );

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className="rounded-full hover:ring-2 hover:ring-blue-500/40 transition-all cursor-pointer shrink-0"
        title={t('feed.editProfile')}
        aria-label={t('feed.editProfile')}
      >
        {content}
      </button>
    );
  }
  return content;
}

function sanitizeDigits(raw?: string): string {
  return (raw || '').replace(/\D/g, '');
}

function isSafeHttpUrl(url?: string): boolean {
  return typeof url === 'string' && /^https?:\/\//i.test(url);
}

function NativeSponsorCard({ sponsor }: { sponsor: SponsorItem }) {
  const { t } = useTranslation();
  const cardRef = useRef<HTMLElement | null>(null);
  const impressedRef = useRef(false);
  const phoneDigits = sanitizeDigits(sponsor.contact?.phoneRaw);
  const instagramHandle = (sponsor.contact?.instagram || '').replace(/^@/, '').trim();
  const hasSite = isSafeHttpUrl(sponsor.url);

  // Track unique impression when the Feed sponsor card becomes visible in the viewport
  useEffect(() => {
    const el = cardRef.current;
    if (!el || impressedRef.current) return;

    const recordImpression = () => {
      if (impressedRef.current) return;
      impressedRef.current = true;
      trackSponsorMetric({
        sponsorId: sponsor.id,
        sponsorName: sponsor.name,
        eventType: 'impression',
        placement: 'feed',
      });
    };

    if (typeof IntersectionObserver === 'undefined') {
      recordImpression();
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          recordImpression();
          observer.disconnect();
        }
      },
      { threshold: 0.4 }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [sponsor.id, sponsor.name]);

  const handleFeedSponsorClick = (channel: SponsorChannel) => {
    trackSponsorMetric({
      sponsorId: sponsor.id,
      sponsorName: sponsor.name,
      eventType: 'click',
      placement: 'feed',
      channel,
    });
  };

  return (
    <article
      ref={cardRef}
      className="bg-white rounded-3xl border border-slate-200/80 shadow-xs p-4 space-y-3"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
          {t('feed.partnerLabel')}
        </span>
        {sponsor.badge && (
          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200">
            {t(`sponsor.badges.${sponsor.badge}`, { defaultValue: sponsor.badge })}
          </span>
        )}
      </div>

      <div className="flex items-center gap-3">
        {sponsor.logo ? (
          <div
            className={`${
              sponsor.logo.layout === 'wide' ? 'h-12 w-32' : 'w-12 h-12'
            } rounded-xl border border-slate-200/80 bg-white flex items-center justify-center shrink-0 overflow-hidden ${
              sponsor.logo.padClass || 'p-1.5'
            }`}
          >
            <img
              src={sponsor.logo.url}
              alt={sponsor.name}
              className="w-full h-full object-contain"
              loading="lazy"
            />
          </div>
        ) : (
          <div
            className={`w-12 h-12 rounded-xl flex items-center justify-center text-xs font-extrabold shrink-0 ${sponsor.monogram.accentClass}`}
          >
            {sponsor.monogram.text}
          </div>
        )}
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-extrabold text-slate-900 truncate">{sponsor.name}</h3>
          <p className="text-[11.5px] leading-snug text-slate-500 line-clamp-2 mt-0.5">
            {sponsor.tagline}
          </p>
        </div>
      </div>

      <div className="flex items-center flex-wrap gap-1.5 pt-1 border-t border-slate-100">
        {phoneDigits && (
          <>
            <a
              href={`tel:+${phoneDigits}`}
              onClick={() => handleFeedSponsorClick('phone')}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-[11px] font-bold bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-200 transition-colors"
            >
              <Phone className="w-3 h-3" />
              <span>{sponsor.contact?.phoneDisplay || t('feed.callLabel')}</span>
            </a>
            <a
              href={`https://wa.me/${phoneDigits}`}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => handleFeedSponsorClick('whatsapp')}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-[11px] font-bold bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 transition-colors"
            >
              <span>WhatsApp</span>
            </a>
          </>
        )}
        {instagramHandle && (
          <a
            href={`https://instagram.com/${encodeURIComponent(instagramHandle)}`}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => handleFeedSponsorClick('instagram')}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-[11px] font-bold bg-pink-50 hover:bg-pink-100 text-pink-700 border border-pink-200 transition-colors"
          >
            <span>@{instagramHandle}</span>
          </a>
        )}
        {hasSite && (
          <a
            href={sponsor.url}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => handleFeedSponsorClick('site')}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-[11px] font-bold bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 transition-colors ml-auto"
          >
            <Globe className="w-3 h-3" />
            <span>{sponsor.ctaLabel || t('feed.siteLabel')}</span>
          </a>
        )}
      </div>
    </article>
  );
}

function RunRouteMapPreview({
  encodedPolyline,
  distance,
  timeFormatted,
  paceFormatted,
  elevationGain,
}: {
  encodedPolyline: string;
  distance?: number;
  timeFormatted?: string;
  paceFormatted?: string;
  elevationGain?: number;
}) {
  const { t } = useTranslation();
  const decoded = useMemo(
    () => decodePolylineToSvgPath(encodedPolyline, 360, 190, 22),
    [encodedPolyline]
  );

  if (!decoded) return null;

  return (
    <div className="relative rounded-2xl overflow-hidden bg-slate-900 border border-slate-800">
      <div
        className="absolute inset-0 opacity-20"
        style={{
          backgroundImage:
            'radial-gradient(circle at 1px 1px, rgba(148,163,184,0.6) 1px, transparent 0)',
          backgroundSize: '20px 20px',
        }}
        aria-hidden="true"
      />
      <div className="relative z-10 flex items-center justify-between px-3 pt-2.5">
        <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-orange-300 bg-orange-500/15 border border-orange-400/25 px-2 py-0.5 rounded-full">
          <MapPin className="w-3 h-3" />
          {t('feed.gpsRoute')}
        </span>
      </div>
      <svg viewBox="0 0 360 190" className="w-full h-44 block relative z-10 -mt-2" role="img" aria-label={t('feed.gpsRouteAria')}>
        <defs>
          <linearGradient id="routeGrad" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#38bdf8" />
            <stop offset="100%" stopColor="#f97316" />
          </linearGradient>
        </defs>
        <path
          d={decoded.path}
          fill="none"
          stroke="#f97316"
          strokeOpacity="0.22"
          strokeWidth="9"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d={decoded.path}
          fill="none"
          stroke="url(#routeGrad)"
          strokeWidth="3.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx={decoded.start.x} cy={decoded.start.y} r="4.5" fill="#10b981" stroke="#0f172a" strokeWidth="2" />
        <circle cx={decoded.end.x} cy={decoded.end.y} r="5" fill="#f97316" stroke="#ffffff" strokeWidth="2" />
      </svg>
      <div className="relative z-10 px-3 pb-3 pt-1 bg-gradient-to-t from-slate-950/90 to-transparent flex items-end justify-between gap-2 text-white">
        <div>
          <span className="block text-[9px] uppercase font-bold tracking-wider text-slate-400">{t('feed.dist')}</span>
          <span className="text-base font-black leading-tight tabular-nums">
            {distance ? formatFeedDistance(distance) : '0'} <span className="text-[11px] font-bold text-slate-300">km</span>
          </span>
        </div>
        <div>
          <span className="block text-[9px] uppercase font-bold tracking-wider text-slate-400">{t('feed.time')}</span>
          <span className="text-sm font-extrabold leading-tight tabular-nums">{timeFormatted || '--'}</span>
        </div>
        <div>
          <span className="block text-[9px] uppercase font-bold tracking-wider text-slate-400">{t('feed.pace')}</span>
          <span className="text-sm font-extrabold leading-tight tabular-nums text-sky-300">{paceFormatted || '--'}</span>
        </div>
        {typeof elevationGain === 'number' && elevationGain > 0 && (
          <div>
            <span className="block text-[9px] uppercase font-bold tracking-wider text-slate-400">D+</span>
            <span className="text-sm font-extrabold leading-tight tabular-nums text-emerald-300">+{Math.round(elevationGain)}m</span>
          </div>
        )}
      </div>
    </div>
  );
}

export default function FeedTab({
  runs,
  photosByRun,
  userProfile,
  athleteName,
  athleteAvatarUrl,
  isProfileComplete,
  isCloudSessionActive,
  monthlyGoal,
  weeklyGoal,
  monthKm,
  weekKm,
  monthElevation,
  unlockedBadges,
  onSelectRun,
  onShareRun,
  onGenerateWorkoutPlan,
  onOpenBadges,
  onOpenProfile,
  onOpenAddRun,
  onOpenLightbox,
}: FeedTabProps) {
  const { t } = useTranslation();
  const [filter, setFilter] = useState<FeedFilter>('all');
  const [visibleCount, setVisibleCount] = useState(12);
  const [communityPosts, setCommunityPosts] = useState<CommunityPostRecord[]>(() =>
    loadCommunityPosts()
  );
  const [interactions, setInteractions] = useState<FeedInteractionsMap>(() =>
    loadFeedInteractions()
  );
  const [currentActorId, setCurrentActorId] = useState<string>(() => getFeedActorIdSync());

  // Social: search, friends, feed views, remote athlete feed & real-time notifications
  const [searchQuery, setSearchQuery] = useState('');
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [directoryAthletes, setDirectoryAthletes] = useState<PublicAthleteSummary[]>([]);
  const [searchResults, setSearchResults] = useState<PublicAthleteSummary[]>([]);
  const [searchingAthletes, setSearchingAthletes] = useState(false);
  const [myCloudUserId, setMyCloudUserId] = useState<string | null>(null);
  const [cloudAuthChecked, setCloudAuthChecked] = useState(false);
  const [friendIds, setFriendIds] = useState<string[]>(() => getStoredFriends());
  const [friendsList, setFriendsList] = useState<PublicAthleteSummary[]>([]);
  const [showFriendsModal, setShowFriendsModal] = useState(false);
  const [togglingFriendId, setTogglingFriendId] = useState<string | null>(null);
  const [viewsList, setViewsList] = useState<FeedViewerRecord[]>(() => getFeedViews());
  const [showViewsModal, setShowViewsModal] = useState(false);
  const [notifications, setNotifications] = useState<SocialNotificationRecord[]>([]);
  const [showNotificationsModal, setShowNotificationsModal] = useState(false);
  const [liveToast, setLiveToast] = useState<SocialNotificationRecord | null>(null);
  const [alertNotice, setAlertNotice] = useState<{
    message: string;
    athleteId?: string;
    athleteName?: string;
    requiresAuth?: boolean;
  } | null>(null);
  const [signingInGoogle, setSigningInGoogle] = useState(false);
  const [searchRefreshTick, setSearchRefreshTick] = useState(0);
  const [viewingAthleteFeed, setViewingAthleteFeed] = useState<RemoteAthleteFeed | null>(null);
  const [loadingRemoteFeed, setLoadingRemoteFeed] = useState(false);
  const seenNotifIdsRef = useRef<Set<string>>(new Set());
  const alertTimerRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const showTimedAlert = useCallback(
    (payload: {
      message: string;
      athleteId?: string;
      athleteName?: string;
      requiresAuth?: boolean;
    }) => {
      setAlertNotice(payload);
      if (alertTimerRef.current !== null) window.clearTimeout(alertTimerRef.current);
      alertTimerRef.current = window.setTimeout(() => {
        setAlertNotice(null);
      }, payload.requiresAuth ? 8000 : 4500);
    },
    []
  );

  const syncRemoteInteractions = useCallback(async () => {
    const remoteData = await fetchRemoteFeedInteractions();
    setInteractions(remoteData);
  }, []);

  const syncSocialState = useCallback(async () => {
    const [friendsRes, viewsRes, notifsRes] = await Promise.all([
      fetchMyFriends(),
      fetchMyFeedViews(),
      fetchSocialNotifications(),
    ]);
    setMyCloudUserId(friendsRes.currentUserId ?? null);
    setCloudAuthChecked(true);
    setFriendIds(friendsRes.friendIds);
    setFriendsList(friendsRes.friends);
    const friendSet = new Set(friendsRes.friendIds);
    directoryAthletesRef.current = directoryAthletesRef.current.map((u) => ({
      ...u,
      isFriend: friendSet.has(u.id),
    }));
    setDirectoryAthletes((prev) => prev.map((u) => ({ ...u, isFriend: friendSet.has(u.id) })));
    setSearchResults((prev) => prev.map((u) => ({ ...u, isFriend: friendSet.has(u.id) })));
    setViewingAthleteFeed((prev) =>
      prev ? { ...prev, isFriend: friendSet.has(prev.athlete.id) } : prev
    );
    setViewsList(viewsRes);
    setNotifications(notifsRes.notifications);
    for (const n of notifsRes.notifications) {
      seenNotifIdsRef.current.add(n.id);
    }
  }, []);

  // Re-sync friends and directory immediately whenever cloud session changes (Direct App, Strava, or Google)
  useEffect(() => {
    if (isCloudSessionActive === undefined) return;
    void syncSocialState();
    setSearchRefreshTick((t) => t + 1);
  }, [isCloudSessionActive, syncSocialState]);

  useEffect(() => {
    void syncRemoteInteractions();
    void syncSocialState();

    let unsubSse: (() => void) | null = null;
    const startRealtimeStream = () => {
      if (unsubSse) {
        unsubSse();
        unsubSse = null;
      }
      unsubSse = subscribeSocialNotifications({
        onNotification: (notif) => {
          if (seenNotifIdsRef.current.has(notif.id)) return;
          seenNotifIdsRef.current.add(notif.id);
          setNotifications((prev) =>
            prev.some((n) => n.id === notif.id) ? prev : [notif, ...prev].slice(0, 30)
          );
          if (notif.type === 'feed_viewed') {
            setViewsList((prev) => {
              const filtered = prev.filter((v) => v.viewerId !== notif.actorUserId);
              return [
                {
                  viewerId: notif.actorUserId,
                  viewerName: notif.actorName,
                  viewerAvatarUrl: notif.actorAvatarUrl || undefined,
                  viewedAt: notif.createdAt,
                },
                ...filtered,
              ].slice(0, 50);
            });
          }
          setLiveToast(notif);
          if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
          toastTimerRef.current = window.setTimeout(() => {
            setLiveToast(null);
          }, 6000);

          if (
            typeof window !== 'undefined' &&
            'Notification' in window &&
            Notification.permission === 'granted' &&
            document.visibilityState !== 'visible'
          ) {
            const body =
              notif.type === 'friend_added'
                ? `${notif.actorName} adicionou você como amigo!`
                : `${notif.actorName} visualizou seu feed agora.`;
            try {
              new Notification('Corridas de Rua', { body });
            } catch {
              // Ignore browser notification errors
            }
          }
        },
        onReconnect: () => {
          void syncSocialState();
        },
      });
    };

    // Start SSE stream immediately for Strava cookie or Firebase sessions
    startRealtimeStream();

    const unsubAuth = onAuthStateChanged(auth, () => {
      setCurrentActorId(getFeedActorIdSync());
      void syncRemoteInteractions();
      void syncSocialState();
      startRealtimeStream();
      setSearchRefreshTick((t) => t + 1);
    });

    const handleFocus = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        void syncRemoteInteractions();
        void syncSocialState();
      }
    };
    window.addEventListener('focus', handleFocus);
    document.addEventListener('visibilitychange', handleFocus);

    return () => {
      unsubAuth();
      if (unsubSse) unsubSse();
      if (alertTimerRef.current !== null) window.clearTimeout(alertTimerRef.current);
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
      window.removeEventListener('focus', handleFocus);
      document.removeEventListener('visibilitychange', handleFocus);
    };
  }, [syncRemoteInteractions, syncSocialState]);

  const normalizeLocalSearch = useCallback(
    (value: string) =>
      value
        .trim()
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, ''),
    []
  );

  const directoryAthletesRef = useRef<PublicAthleteSummary[]>([]);

  // Preload all registered athletes on mount and whenever auth/profile/refresh changes
  useEffect(() => {
    let cancelled = false;
    void searchPublicAthletes('', { includeSelf: true }).then((res) => {
      if (cancelled || !res.ok) return;
      if (res.currentUserId) setMyCloudUserId(res.currentUserId);
      // Show other athletes first so friends/discovery appear at the top, followed by self
      const ordered = [...res.users].sort((a, b) => Number(Boolean(a.isSelf)) - Number(Boolean(b.isSelf)));
      directoryAthletesRef.current = ordered;
      setDirectoryAthletes(ordered);
      if (!searchQuery.trim()) {
        setSearchResults(ordered);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [searchRefreshTick, athleteName]);

  // Debounced live athlete search (instant local match + authoritative server query)
  useEffect(() => {
    if (!isSearchOpen && !searchQuery.trim()) return;
    let cancelled = false;
    const trimmed = searchQuery.trim();
    const cachedList = directoryAthletesRef.current;

    // Provide instant accent-insensitive token filtering from preloaded directory while server responds
    if (cachedList.length > 0) {
      if (!trimmed) {
        setSearchResults(cachedList);
      } else {
        const tokens = normalizeLocalSearch(trimmed).split(/\s+/).filter(Boolean);
        setSearchResults(
          cachedList.filter((u) => {
            const normName = normalizeLocalSearch(u.name);
            return tokens.every((tok) => normName.includes(tok));
          })
        );
      }
    }

    setSearchingAthletes(true);
    const timer = window.setTimeout(() => {
      void searchPublicAthletes(trimmed, { includeSelf: true }).then((res) => {
        if (cancelled) return;
        if (res.currentUserId) setMyCloudUserId(res.currentUserId);
        if (res.ok) {
          const ordered = [...res.users].sort(
            (a, b) => Number(Boolean(a.isSelf)) - Number(Boolean(b.isSelf))
          );
          setSearchResults(ordered);
          if (!trimmed) {
            directoryAthletesRef.current = ordered;
            setDirectoryAthletes(ordered);
          }
        }
        setSearchingAthletes(false);
      });
    }, trimmed ? 180 : 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [searchQuery, isSearchOpen, searchRefreshTick, athleteName, normalizeLocalSearch]);

  const unreadNotificationsCount = useMemo(
    () => notifications.filter((n) => !n.readAt).length,
    [notifications]
  );

  const handleQuickGoogleSignIn = useCallback(async () => {
    if (signingInGoogle) return;
    setSigningInGoogle(true);
    try {
      await signInWithGoogle();
      setAlertNotice(null);
      await syncSocialState();
      setSearchRefreshTick((t) => t + 1);
    } catch {
      showTimedAlert({
        message: 'Não foi possível concluir o login com Google. Tente novamente.',
        requiresAuth: true,
      });
    } finally {
      setSigningInGoogle(false);
    }
  }, [signingInGoogle, syncSocialState, showTimedAlert]);

  const handleToggleFriend = useCallback(
    async (targetId: string, targetName?: string) => {
      if (togglingFriendId === targetId) return;
      setTogglingFriendId(targetId);
      try {
        const res = await toggleFriendRemote(targetId);
        if (!res.ok) {
          showTimedAlert({
            message:
              res.error ||
              'Entre na sua conta (Google, Strava ou Cadastro Direto) para adicionar amigos.',
            requiresAuth: res.requiresAuth,
          });
          return;
        }
        const nextSet = new Set(res.friendIds);
        setFriendIds(res.friendIds);
        if (Array.isArray(res.friends)) {
          setFriendsList(res.friends);
        } else {
          void fetchMyFriends().then((f) => {
            if (f.ok) setFriendsList(f.friends);
          });
        }
        directoryAthletesRef.current = directoryAthletesRef.current.map((u) => ({
          ...u,
          isFriend: nextSet.has(u.id),
        }));
        setDirectoryAthletes((prev) => prev.map((u) => ({ ...u, isFriend: nextSet.has(u.id) })));
        setSearchResults((prev) => prev.map((u) => ({ ...u, isFriend: nextSet.has(u.id) })));
        setViewingAthleteFeed((prev) =>
          prev && prev.athlete.id === targetId ? { ...prev, isFriend: res.isFriend } : prev
        );
        if (res.isFriend && targetName) {
          setAlertNotice(null);
        }
      } finally {
        setTogglingFriendId(null);
      }
    },
    [togglingFriendId, showTimedAlert]
  );

  const handleOpenAthleteFeed = useCallback(
    async (athleteId: string) => {
      setLoadingRemoteFeed(true);
      setIsSearchOpen(false);
      setShowViewsModal(false);
      setShowNotificationsModal(false);
      try {
        const remoteFeed = await fetchUserPublicFeed(athleteId);
        if (!remoteFeed) {
          showTimedAlert({ message: 'Não foi possível carregar o feed deste atleta.' });
          return;
        }
        setViewingAthleteFeed(remoteFeed);
        setVisibleCount(12);
        void syncRemoteInteractions();
      } finally {
        setLoadingRemoteFeed(false);
      }
    },
    [showTimedAlert, syncRemoteInteractions]
  );

  const handleMarkAllNotificationsRead = useCallback(async () => {
    const nowIso = new Date().toISOString();
    setNotifications((prev) => prev.map((n) => (n.readAt ? n : { ...n, readAt: nowIso })));
    await markSocialNotificationsRead();
  }, []);

  // Composer state
  const [isComposerOpen, setIsComposerOpen] = useState(false);
  const [postText, setPostText] = useState('');
  const [postTag, setPostTag] = useState<NonNullable<CommunityPostRecord['tag']>>('Treino');
  const [postPhotoUrl, setPostPhotoUrl] = useState<string | null>(null);
  const [composerError, setComposerError] = useState('');
  const [isCompressing, setIsCompressing] = useState(false);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);

  // Expanded comments & inputs
  const [openCommentsId, setOpenCommentsId] = useState<string | null>(null);
  const [commentDraft, setCommentDraft] = useState('');
  const [pendingDeletePostId, setPendingDeletePostId] = useState<string | null>(null);

  const unlockedBadgeDefs = useMemo(
    () => BADGE_DEFINITIONS.filter(b => Boolean(unlockedBadges[b.id]) || b.check(runs)),
    [runs, unlockedBadges]
  );

  const allItems = useMemo(
    () =>
      buildHybridFeedItems({
        runs,
        photosByRun,
        userProfile,
        athleteName,
        athleteAvatarUrl,
        monthlyGoal,
        weeklyGoal,
        monthKm,
        weekKm,
        monthElevation,
        unlockedBadges,
        communityPosts,
        interactions,
      }),
    [
      runs,
      photosByRun,
      userProfile,
      athleteName,
      athleteAvatarUrl,
      monthlyGoal,
      weeklyGoal,
      monthKm,
      weekKm,
      monthElevation,
      unlockedBadges,
      communityPosts,
      interactions,
    ]
  );

  const remoteFeedItems = useMemo<FeedItem[]>(() => {
    if (!viewingAthleteFeed) return [];
    const { athlete, runs: remoteRuns } = viewingAthleteFeed;
    return remoteRuns.map((run) => {
      const itemId = `social-run:${athlete.id}:${run.id}`;
      const saved = interactions[itemId];
      const reactions = saved?.reactions
        ? {
            fire: Number(saved.reactions.fire) || 0,
            lightning: Number(saved.reactions.lightning) || 0,
            muscle: Number(saved.reactions.muscle) || 0,
            run: Number(saved.reactions.run) || 0,
            userReactedWith: saved.reactions.userReactedWith,
          }
        : emptyReactions();
      const comments = Array.isArray(saved?.comments) ? saved.comments : [];
      const createdAt =
        run.startTime && /^\d{2}:\d{2}$/.test(run.startTime)
          ? `${run.date}T${run.startTime}:00`
          : run.date;
      return {
        id: itemId,
        type: 'run_activity',
        createdAt,
        user: {
          id: athlete.id,
          name: athlete.name,
          avatarUrl: athlete.avatarUrl,
        },
        data: {
          runId: run.id,
          run,
          workoutType: run.type,
          distance: run.distance,
          paceFormatted: formatFeedPace(run.paceSeconds),
          timeFormatted: formatFeedTime(run.timeSeconds),
          elevationGain: run.elevationGain,
          summaryPolyline: run.summaryPolyline,
          notes: run.notes,
          source: run.source,
        },
        reactions,
        comments,
        commentsCount: comments.length,
      };
    });
  }, [viewingAthleteFeed, interactions]);

  const filteredItems = useMemo(() => {
    const base = viewingAthleteFeed
      ? remoteFeedItems
      : filter === 'all'
        ? allItems
        : filter === 'runs'
          ? allItems.filter(i => i.type === 'run_activity')
          : filter === 'ai'
            ? allItems.filter(i => i.type === 'ai_coaching_tip')
            : filter === 'badges'
              ? allItems.filter(i => i.type === 'badge_unlocked')
              : allItems.filter(i => i.type === 'community_post');

    const term = searchQuery.trim().toLowerCase();
    if (!term || viewingAthleteFeed) return base;
    return base.filter((item) => {
      if (item.user.name.toLowerCase().includes(term)) return true;
      if (item.data.notes?.toLowerCase().includes(term)) return true;
      if (item.data.postText?.toLowerCase().includes(term)) return true;
      if (item.data.workoutType?.toLowerCase().includes(term)) return true;
      return false;
    });
  }, [allItems, remoteFeedItems, viewingAthleteFeed, filter, searchQuery]);

  const displayedItems = useMemo(
    () => filteredItems.slice(0, visibleCount),
    [filteredItems, visibleCount]
  );

  const isItemOwnedByMe = useCallback(
    (item: FeedItem) =>
      item.user.id === 'me' ||
      item.user.id === 'ai-coach' ||
      (myCloudUserId !== null && item.user.id === myCloudUserId),
    [myCloudUserId]
  );

  const isItemAuthorFriend = useCallback(
    (item: FeedItem) =>
      friendIds.includes(item.user.id) ||
      Boolean(viewingAthleteFeed && viewingAthleteFeed.athlete.id === item.user.id && viewingAthleteFeed.isFriend),
    [friendIds, viewingAthleteFeed]
  );

  const handleToggleReaction = (item: FeedItem, key: FeedReactionKey) => {
    const own = isItemOwnedByMe(item);
    const friend = isItemAuthorFriend(item);
    if (!own && !friend) {
      showTimedAlert({
        message: `Adicione ${item.user.name} como amigo para interagir e curtir as publicações!`,
        athleteId: item.user.id,
        athleteName: item.user.name,
      });
      return;
    }

    const itemId = item.id;
    setInteractions(prev => {
      const current = prev[itemId] || { reactions: emptyReactions(), comments: [] };
      const nextReactions = { ...current.reactions };
      const previousKey = nextReactions.userReactedWith;

      if (previousKey === key) {
        nextReactions[key] = Math.max(0, (nextReactions[key] || 0) - 1);
        nextReactions.userReactedWith = undefined;
      } else {
        if (previousKey) {
          nextReactions[previousKey] = Math.max(0, (nextReactions[previousKey] || 0) - 1);
        }
        nextReactions[key] = (nextReactions[key] || 0) + 1;
        nextReactions.userReactedWith = key;
      }

      const nextMap: FeedInteractionsMap = {
        ...prev,
        [itemId]: { ...current, reactions: nextReactions },
      };
      saveFeedInteractions(nextMap);
      return nextMap;
    });

    void sendRemoteReaction(itemId, key, currentActorId).then((ok) => {
      if (!ok) {
        void syncRemoteInteractions();
      }
    });
  };

  const handleAddComment = (itemId: string) => {
    const trimmed = commentDraft.trim();
    if (!trimmed) return;
    const actorId = getFeedActorIdSync();
    const newComment: FeedComment = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      authorId: actorId,
      authorName: athleteName.trim() || t('feed.defaultAuthorYou'),
      authorAvatarUrl: athleteAvatarUrl || undefined,
      text: trimmed.slice(0, 280),
      createdAt: new Date().toISOString(),
    };
    setInteractions(prev => {
      const current = prev[itemId] || { reactions: emptyReactions(), comments: [] };
      const nextMap: FeedInteractionsMap = {
        ...prev,
        [itemId]: {
          ...current,
          comments: [...current.comments, newComment],
        },
      };
      saveFeedInteractions(nextMap);
      return nextMap;
    });
    setCommentDraft('');

    void sendRemoteComment(itemId, newComment, actorId);
  };

  const handleDeleteComment = (itemId: string, commentId: string) => {
    const actorId = getFeedActorIdSync();
    setInteractions(prev => {
      const current = prev[itemId];
      if (!current) return prev;
      const nextMap: FeedInteractionsMap = {
        ...prev,
        [itemId]: {
          ...current,
          comments: current.comments.filter(c => c.id !== commentId),
        },
      };
      saveFeedInteractions(nextMap);
      return nextMap;
    });

    void deleteRemoteComment(commentId, actorId);
  };

  const handlePickPostPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setComposerError('');
    setIsCompressing(true);
    try {
      const dataUrl = await compressImageToDataUrl(file, 960, 0.72);
      setPostPhotoUrl(dataUrl);
    } catch {
      setComposerError(t('feed.errProcessImage'));
    } finally {
      setIsCompressing(false);
    }
  };

  const handlePublishPost = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = postText.trim();
    if (!trimmed && !postPhotoUrl) {
      setComposerError(t('feed.errEmptyPost'));
      return;
    }
    const newPost: CommunityPostRecord = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      text: trimmed.slice(0, 500),
      tag: postTag,
      photoDataUrl: postPhotoUrl || undefined,
      createdAt: new Date().toISOString(),
    };
    const next = [newPost, ...communityPosts];
    const saved = saveCommunityPosts(next);
    if (!saved) {
      setComposerError(t('feed.errStorageFull'));
      return;
    }
    setCommunityPosts(next);
    setPostText('');
    setPostPhotoUrl(null);
    setComposerError('');
    setIsComposerOpen(false);
    setFilter('all');
  };

  const handleDeletePost = (postId: string) => {
    const rawId = postId.replace(/^post-/, '');
    if (pendingDeletePostId !== rawId) {
      setPendingDeletePostId(rawId);
      return;
    }
    const next = communityPosts.filter(p => p.id !== rawId);
    setCommunityPosts(next);
    saveCommunityPosts(next);
    setPendingDeletePostId(null);
  };

  const renderReactionsAndComments = (item: FeedItem) => {
    const isCommentsOpen = openCommentsId === item.id;
    const isReactionLocked = !isItemOwnedByMe(item) && !isItemAuthorFriend(item);

    return (
      <div className="pt-2.5 border-t border-slate-100 space-y-2.5">
        <div className="flex items-center justify-between gap-1.5">
          <div className="flex items-center gap-1 flex-wrap">
            {REACTION_META.map(meta => {
              const count = item.reactions[meta.key] || 0;
              const isActive = item.reactions.userReactedWith === meta.key;
              const reactionLabel = t(`feed.reactions.${meta.key}`, { defaultValue: meta.label });
              return (
                <button
                  key={meta.key}
                  type="button"
                  onClick={() => handleToggleReaction(item, meta.key)}
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-full text-[11px] font-bold border transition-all active:scale-95 ${
                    isReactionLocked
                      ? 'bg-slate-50 border-slate-200/80 text-slate-400 opacity-65 cursor-not-allowed'
                      : isActive
                        ? 'bg-blue-50 border-blue-300 text-blue-700 shadow-2xs cursor-pointer'
                        : 'bg-slate-50 border-slate-200/80 text-slate-600 hover:bg-slate-100 cursor-pointer'
                  }`}
                  title={
                    isReactionLocked
                      ? `Adicione ${item.user.name} como amigo para curtir`
                      : reactionLabel
                  }
                  aria-pressed={isActive}
                >
                  {isReactionLocked && <Lock className="w-2.5 h-2.5 text-slate-400" />}
                  <span aria-hidden="true" className="text-xs leading-none">
                    {meta.emoji}
                  </span>
                  {count > 0 ? (
                    <span className="tabular-nums">{count}</span>
                  ) : (
                    <span className="text-[10px] font-semibold hidden xs:inline">{reactionLabel}</span>
                  )}
                </button>
              );
            })}
          </div>
          <button
            type="button"
            onClick={() => {
              setOpenCommentsId(prev => (prev === item.id ? null : item.id));
              setCommentDraft('');
            }}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold border transition-colors shrink-0 cursor-pointer ${
              isCommentsOpen
                ? 'bg-slate-900 text-white border-slate-900'
                : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
            }`}
            aria-expanded={isCommentsOpen}
          >
            <MessageCircle className="w-3.5 h-3.5" />
            <span className="tabular-nums">{item.commentsCount}</span>
          </button>
        </div>

        {isCommentsOpen && (
          <div className="bg-slate-50 rounded-2xl p-3 border border-slate-200/80 space-y-2.5 animate-in fade-in">
            {item.comments.length === 0 ? (
              <p className="text-[11px] text-slate-400 text-center py-1">
                {t('feed.commentsEmpty')}
              </p>
            ) : (
              <div className="space-y-2 max-h-48 overflow-y-auto pr-0.5">
                {item.comments.map(comment => (
                  <div
                    key={comment.id}
                    className="flex items-start gap-2 bg-white rounded-xl p-2 border border-slate-200/70"
                  >
                    <AvatarCircle
                      avatarUrl={comment.authorAvatarUrl || athleteAvatarUrl}
                      name={comment.authorName}
                      size="sm"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-bold text-slate-800 truncate">
                          {comment.authorName}
                        </span>
                        <span className="text-[10px] text-slate-400 shrink-0">
                          {formatFeedDateLabel(comment.createdAt)}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 break-words leading-snug mt-0.5">
                        {comment.text}
                      </p>
                    </div>
                    {(!comment.authorId || comment.authorId === currentActorId) && (
                      <button
                        type="button"
                        onClick={() => handleDeleteComment(item.id, comment.id)}
                        className="text-slate-300 hover:text-rose-500 transition-colors p-0.5 cursor-pointer shrink-0"
                        title={t('feed.removeNote')}
                        aria-label={t('feed.removeNote')}
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}

            <form
              onSubmit={e => {
                e.preventDefault();
                handleAddComment(item.id);
              }}
              className="flex items-center gap-1.5"
            >
              <input
                type="text"
                value={commentDraft}
                onChange={e => setCommentDraft(e.target.value)}
                placeholder={t('feed.commentPlaceholder')}
                maxLength={280}
                className="flex-1 min-w-0 bg-white border border-slate-200 rounded-xl px-3 py-1.5 text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
              />
              <button
                type="submit"
                disabled={!commentDraft.trim()}
                className="p-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-40 text-white transition-colors cursor-pointer shrink-0"
                aria-label={t('feed.sendComment')}
              >
                <Send className="w-3.5 h-3.5" />
              </button>
            </form>
            <p className="text-[10px] text-slate-400 text-right">{t('feed.savedOfflineDevice')}</p>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-4 animate-in fade-in">
      {/* Real-time social notification toast */}
      {liveToast && (
        <div className="bg-slate-900 text-white rounded-2xl p-3 shadow-lg border border-slate-700/80 flex items-center justify-between gap-3 animate-in fade-in">
          <div className="flex items-center gap-2.5 min-w-0">
            <AvatarCircle avatarUrl={liveToast.actorAvatarUrl} name={liveToast.actorName} size="sm" />
            <div className="min-w-0">
              <p className="text-xs font-bold leading-snug">
                {liveToast.type === 'friend_added'
                  ? `${liveToast.actorName} adicionou você como amigo!`
                  : `${liveToast.actorName} visualizou seu feed agora.`}
              </p>
              <p className="text-[10px] text-slate-300">Notificação em tempo real</p>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                const actorId = liveToast.actorUserId;
                setLiveToast(null);
                void handleOpenAthleteFeed(actorId);
              }}
              className="px-2.5 py-1 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-[11px] font-bold cursor-pointer"
            >
              Ver
            </button>
            <button
              type="button"
              onClick={() => setLiveToast(null)}
              className="p-1 text-slate-400 hover:text-white cursor-pointer"
              aria-label="Fechar aviso"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Friendship / Auth required notice */}
      {alertNotice && (
        <div className="bg-amber-50 border border-amber-200 text-amber-900 p-3 rounded-2xl text-xs flex items-center justify-between gap-2.5 animate-in fade-in">
          <div className="flex items-center gap-2 min-w-0">
            <ShieldAlert className="w-4 h-4 shrink-0 text-amber-600" />
            <span className="font-medium leading-snug">{alertNotice.message}</span>
          </div>
          {alertNotice.requiresAuth ? (
            <button
              type="button"
              disabled={signingInGoogle}
              onClick={() => void handleQuickGoogleSignIn()}
              className="px-2.5 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-bold shrink-0 inline-flex items-center gap-1 cursor-pointer disabled:opacity-60"
            >
              {signingInGoogle ? (
                <Loader2 className="w-3 h-3 animate-spin" />
              ) : (
                <LogIn className="w-3 h-3" />
              )}
              <span>Entrar com Google</span>
            </button>
          ) : alertNotice.athleteId ? (
            <button
              type="button"
              disabled={togglingFriendId === alertNotice.athleteId}
              onClick={() =>
                void handleToggleFriend(alertNotice.athleteId!, alertNotice.athleteName)
              }
              className="px-2.5 py-1 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-bold shrink-0 inline-flex items-center gap-1 cursor-pointer"
            >
              <UserPlus className="w-3 h-3" />
              <span>Adicionar</span>
            </button>
          ) : null}
        </div>
      )}

      {/* Social Search, Feed Views & Real-Time Notifications Bar */}
      <section className="space-y-2">
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
            <input
              type="text"
              placeholder="Buscar atleta ou treino no feed..."
              value={searchQuery}
              onFocus={() => setIsSearchOpen(true)}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setIsSearchOpen(true);
              }}
              className="w-full text-xs sm:text-sm pl-9 pr-8 py-2.5 rounded-2xl border border-slate-200 bg-white text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
            />
            {(searchQuery || isSearchOpen) && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setIsSearchOpen(false);
                }}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600 cursor-pointer"
                aria-label="Limpar busca"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => {
              setShowFriendsModal(true);
              void fetchMyFriends().then((res) => {
                if (res.ok) {
                  setFriendIds(res.friendIds);
                  setFriendsList(res.friends);
                }
              });
            }}
            className={`flex items-center gap-1.5 px-3 py-2.5 border rounded-2xl text-xs font-bold shrink-0 cursor-pointer transition-colors ${
              showFriendsModal
                ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
            }`}
            title="Meus amigos"
            aria-label="Meus amigos"
          >
            <UserCheck className="w-4 h-4 text-emerald-600" />
            <span className="tabular-nums">{friendIds.length}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setIsSearchOpen((prev) => !prev);
              setSearchRefreshTick((t) => t + 1);
            }}
            className={`flex items-center gap-1.5 px-3 py-2.5 border rounded-2xl text-xs font-bold shrink-0 cursor-pointer transition-colors ${
              isSearchOpen
                ? 'bg-blue-50 border-blue-200 text-blue-700'
                : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
            }`}
            title="Listar atletas cadastrados"
            aria-label="Listar atletas cadastrados"
          >
            <Users className="w-4 h-4 text-blue-600" />
            <span className="tabular-nums">{directoryAthletes.length}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setShowViewsModal(true);
              void fetchMyFeedViews().then(setViewsList);
            }}
            className="flex items-center gap-1.5 px-3 py-2.5 bg-white border border-slate-200 rounded-2xl text-xs font-bold text-slate-700 hover:bg-slate-50 shrink-0 cursor-pointer"
            title="Quem viu seu feed"
            aria-label="Quem viu seu feed"
          >
            <Eye className="w-4 h-4 text-blue-600" />
            <span className="tabular-nums">{viewsList.length}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setShowNotificationsModal(true);
              void fetchSocialNotifications().then((res) => setNotifications(res.notifications));
            }}
            className="relative flex items-center justify-center p-2.5 bg-white border border-slate-200 rounded-2xl text-slate-700 hover:bg-slate-50 shrink-0 cursor-pointer"
            title="Notificações sociais"
            aria-label="Notificações sociais"
          >
            <Bell className="w-4 h-4 text-slate-700" />
            {unreadNotificationsCount > 0 && (
              <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-600 text-white text-[10px] font-extrabold flex items-center justify-center shadow-xs">
                {unreadNotificationsCount > 9 ? '9+' : unreadNotificationsCount}
              </span>
            )}
          </button>
        </div>

        {/* Athlete Directory / Search Results Panel */}
        {isSearchOpen && (
          <div className="bg-white rounded-3xl border border-slate-200/90 shadow-md p-3.5 space-y-2.5 animate-in fade-in">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500 inline-flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5 text-blue-600" />
                <span>
                  {searchQuery.trim()
                    ? `Atletas encontrados (${searchResults.length})`
                    : `Atletas cadastrados (${searchResults.length})`}
                </span>
              </span>
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setSearchRefreshTick((t) => t + 1)}
                  className="inline-flex items-center gap-1 text-[11px] font-bold text-blue-600 hover:text-blue-700 cursor-pointer"
                  title="Atualizar lista de atletas"
                >
                  <RefreshCw className={`w-3 h-3 ${searchingAthletes ? 'animate-spin' : ''}`} />
                  <span>Atualizar</span>
                </button>
                <button
                  type="button"
                  onClick={() => setIsSearchOpen(false)}
                  className="text-[11px] font-bold text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  Fechar
                </button>
              </div>
            </div>

            {searchingAthletes && searchResults.length === 0 ? (
              <div className="py-4 flex items-center justify-center gap-2 text-xs text-slate-400">
                <Loader2 className="w-4 h-4 animate-spin text-blue-600" />
                <span>Buscando atletas...</span>
              </div>
            ) : searchResults.length === 0 ? (
              <p className="text-xs text-slate-500 text-center py-3 px-2 leading-relaxed">
                {searchQuery.trim()
                  ? 'Nenhum atleta encontrado com esse nome de exibição. Para aparecer na busca, o atleta precisa estar conectado com Google ou Strava.'
                  : 'Nenhum atleta cadastrado ainda. Os corredores aparecem aqui assim que entrarem com Google ou Strava.'}
              </p>
            ) : (
              <div className="space-y-1.5 max-h-64 overflow-y-auto pr-0.5">
                {searchResults.map((athlete) => {
                  const isSelf = Boolean(athlete.isSelf || (myCloudUserId && athlete.id === myCloudUserId));
                  const isFriendNow = cloudAuthChecked ? friendIds.includes(athlete.id) : (friendIds.includes(athlete.id) || athlete.isFriend);
                  const busy = togglingFriendId === athlete.id;
                  return (
                    <div
                      key={athlete.id}
                      className="flex items-center justify-between gap-2 p-2 rounded-2xl bg-slate-50/80 hover:bg-slate-100/80 transition-colors"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          if (isSelf) {
                            setIsSearchOpen(false);
                          } else {
                            void handleOpenAthleteFeed(athlete.id);
                          }
                        }}
                        className="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer"
                      >
                        <AvatarCircle avatarUrl={athlete.avatarUrl} name={athlete.name} size="sm" />
                        <div className="min-w-0">
                          <p className="text-xs font-extrabold text-slate-900 truncate">
                            {athlete.name}
                          </p>
                          <p className="text-[10px] text-slate-500">
                            {athlete.runsCount}{' '}
                            {athlete.runsCount === 1 ? 'corrida sincronizada' : 'corridas sincronizadas'}
                          </p>
                        </div>
                      </button>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {isSelf ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-200 text-[11px] font-bold">
                            <Check className="w-3 h-3" />
                            <span>Você · Visível</span>
                          </span>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => void handleOpenAthleteFeed(athlete.id)}
                              className="px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-[11px] font-bold text-slate-700 cursor-pointer"
                            >
                              Ver Feed
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleToggleFriend(athlete.id, athlete.name)}
                              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-[11px] font-bold transition-colors cursor-pointer disabled:opacity-60 ${
                                isFriendNow
                                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100'
                                  : 'bg-blue-600 text-white hover:bg-blue-700'
                              }`}
                            >
                              {busy ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : isFriendNow ? (
                                <>
                                  <UserCheck className="w-3 h-3" />
                                  <span>Amigos</span>
                                </>
                              ) : (
                                <>
                                  <UserPlus className="w-3 h-3" />
                                  <span>Adicionar</span>
                                </>
                              )}
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Active Remote Athlete Feed Header */}
      {loadingRemoteFeed && (
        <div className="bg-white rounded-3xl border border-slate-200/80 p-6 flex items-center justify-center gap-2 text-xs font-semibold text-slate-500">
          <Loader2 className="w-4 h-4 animate-spin text-blue-600" />
          <span>Carregando feed do atleta...</span>
        </div>
      )}

      {viewingAthleteFeed && !loadingRemoteFeed && (
        <section className="bg-white rounded-3xl border border-blue-200/80 shadow-xs p-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setViewingAthleteFeed(null)}
              className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer shrink-0"
              aria-label="Voltar ao meu feed"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <AvatarCircle
              avatarUrl={viewingAthleteFeed.athlete.avatarUrl}
              name={viewingAthleteFeed.athlete.name}
            />
            <div className="min-w-0">
              <p className="text-xs font-extrabold text-slate-900 truncate">
                {viewingAthleteFeed.athlete.name}
              </p>
              <p className="text-[10px] text-slate-500">
                {viewingAthleteFeed.runs.length}{' '}
                {viewingAthleteFeed.runs.length === 1 ? 'treino no feed' : 'treinos no feed'}
              </p>
            </div>
          </div>

          {!viewingAthleteFeed.isOwn && (
            <button
              type="button"
              disabled={togglingFriendId === viewingAthleteFeed.athlete.id}
              onClick={() =>
                void handleToggleFriend(
                  viewingAthleteFeed.athlete.id,
                  viewingAthleteFeed.athlete.name
                )
              }
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold transition-colors shrink-0 cursor-pointer disabled:opacity-60 ${
                (cloudAuthChecked ? friendIds.includes(viewingAthleteFeed.athlete.id) : viewingAthleteFeed.isFriend)
                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100'
                  : 'bg-blue-600 text-white hover:bg-blue-700'
              }`}
            >
              {(cloudAuthChecked ? friendIds.includes(viewingAthleteFeed.athlete.id) : viewingAthleteFeed.isFriend) ? (
                <>
                  <UserCheck className="w-3.5 h-3.5" />
                  <span>Amigos</span>
                </>
              ) : (
                <>
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>Adicionar</span>
                </>
              )}
            </button>
          )}
        </section>
      )}

      {/* Top Stories / Highlights Strip (shown on own feed) */}
      {!viewingAthleteFeed && (
      <section className="bg-white rounded-3xl border border-slate-200/80 shadow-xs p-3.5 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
            {t('feed.highlightsTitle')}
          </h2>
          <button
            type="button"
            onClick={onOpenBadges}
            className="text-[11px] font-bold text-blue-600 hover:text-blue-700 inline-flex items-center gap-0.5 cursor-pointer"
          >
            <span>
              {unlockedBadgeDefs.length}/{BADGE_DEFINITIONS.length}
            </span>
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="flex items-start gap-3 overflow-x-auto pb-1 -mx-0.5 px-0.5 snap-x">
          {/* New Post Story Trigger */}
          <button
            type="button"
            onClick={() => setIsComposerOpen(prev => !prev)}
            className="flex flex-col items-center gap-1.5 shrink-0 w-16 snap-start cursor-pointer group"
          >
            <div
              className={`w-14 h-14 rounded-full p-0.5 transition-all ${
                isComposerOpen
                  ? 'bg-blue-600 ring-2 ring-blue-300'
                  : 'border-2 border-dashed border-blue-400 bg-blue-50/70 group-hover:bg-blue-100/70'
              } flex items-center justify-center`}
            >
              <Plus
                className={`w-6 h-6 stroke-[2.5] ${
                  isComposerOpen ? 'text-white rotate-45' : 'text-blue-600'
                } transition-transform`}
              />
            </div>
            <span className="text-[10px] font-bold text-slate-700 truncate w-full text-center">
              {t('feed.publish')}
            </span>
          </button>

          {/* Unlocked Badges */}
          {unlockedBadgeDefs.map(badge => {
            const Icon = badge.icon;
            return (
              <button
                key={badge.id}
                type="button"
                onClick={onOpenBadges}
                className="flex flex-col items-center gap-1.5 shrink-0 w-16 snap-start cursor-pointer group"
                title={badge.description}
              >
                <div className="w-14 h-14 rounded-full p-0.5 bg-gradient-to-tr from-amber-400 via-orange-400 to-yellow-300 shadow-xs group-active:scale-95 transition-transform">
                  <div className="w-full h-full rounded-full bg-white flex items-center justify-center">
                    <Icon className="w-6 h-6 text-amber-600" />
                  </div>
                </div>
                <span className="text-[10px] font-semibold text-slate-600 truncate w-full text-center leading-tight">
                  {badge.title.split(' ')[0]}
                </span>
              </button>
            );
          })}

          {unlockedBadgeDefs.length === 0 && (
            <div className="flex items-center px-3 py-2 bg-slate-50 rounded-2xl border border-slate-200/80 self-center">
              <p className="text-[11px] text-slate-500">
                {t('feed.badgesEmptyHint')}
              </p>
            </div>
          )}
        </div>
      </section>
      )}

      {/* Post Composer Card */}
      {isComposerOpen && (
        <form
          onSubmit={handlePublishPost}
          className="bg-white rounded-3xl border border-blue-200/80 shadow-md p-4 space-y-3 animate-in fade-in"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <AvatarCircle
                avatarUrl={athleteAvatarUrl}
                name={athleteName || 'Atleta'}
                size="md"
                onClick={onOpenProfile}
              />
              <div className="min-w-0">
                <p className="text-xs font-extrabold text-slate-900 truncate">
                  {athleteName.trim() || t('feed.newPostFallback')}
                </p>
                <p className="text-[10px] text-slate-400">{t('feed.savedOfflineNote')}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setIsComposerOpen(false)}
              className="p-1.5 text-slate-400 hover:text-slate-600 rounded-lg cursor-pointer"
              aria-label={t('feed.closeComposer')}
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <textarea
            value={postText}
            onChange={e => setPostText(e.target.value)}
            placeholder={t('feed.composerPlaceholder')}
            rows={3}
            maxLength={500}
            className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-3.5 py-2.5 text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/30 resize-none"
          />

          <div className="flex items-center gap-1.5 flex-wrap">
            {POST_TAGS.map(tag => (
              <button
                key={tag}
                type="button"
                onClick={() => setPostTag(tag)}
                className={`px-2.5 py-1 rounded-full text-[11px] font-bold border transition-colors cursor-pointer ${
                  postTag === tag
                    ? 'bg-blue-600 text-white border-blue-600'
                    : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                }`}
              >
                {t(`feed.tags.${tag}`, { defaultValue: tag })}
              </button>
            ))}
          </div>

          {postPhotoUrl && (
            <div className="relative rounded-2xl overflow-hidden border border-slate-200">
              <img
                src={postPhotoUrl}
                alt={t('feed.previewAlt')}
                className="w-full max-h-56 object-cover block"
              />
              <button
                type="button"
                onClick={() => setPostPhotoUrl(null)}
                className="absolute top-2 right-2 w-7 h-7 rounded-full bg-slate-900/75 text-white flex items-center justify-center cursor-pointer"
                aria-label={t('feed.removePhoto')}
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {composerError && (
            <p className="text-[11px] font-semibold text-rose-600">{composerError}</p>
          )}

          <div className="flex items-center justify-between gap-2 pt-1">
            <div className="flex items-center gap-1.5">
              <input
                ref={galleryInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={handlePickPostPhoto}
              />
              <input
                ref={cameraInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                className="hidden"
                onChange={handlePickPostPhoto}
              />
              <button
                type="button"
                disabled={isCompressing}
                onClick={() => galleryInputRef.current?.click()}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-[11px] font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 transition-colors cursor-pointer"
              >
                <ImageIcon className="w-3.5 h-3.5" />
                <span>{t('feed.gallery')}</span>
              </button>
              <button
                type="button"
                disabled={isCompressing}
                onClick={() => cameraInputRef.current?.click()}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-[11px] font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 transition-colors cursor-pointer"
              >
                <Camera className="w-3.5 h-3.5" />
                <span>{t('feed.camera')}</span>
              </button>
            </div>
            <button
              type="submit"
              disabled={isCompressing}
              className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-bold transition-colors cursor-pointer"
            >
              {isCompressing ? t('feed.processing') : t('feed.publish')}
            </button>
          </div>
        </form>
      )}

      {/* Filter Strip (shown on own feed) */}
      {!viewingAthleteFeed && (
      <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 -mx-1 px-1">
        {(
          [
            { id: 'all', label: t('feed.filters.all') },
            { id: 'runs', label: t('feed.filters.runs') },
            { id: 'ai', label: t('feed.filters.ai') },
            { id: 'badges', label: t('feed.filters.badges') },
            { id: 'posts', label: t('feed.filters.posts') },
          ] as Array<{ id: FeedFilter; label: string }>
        ).map(tab => (
          <button
            key={tab.id}
            type="button"
            onClick={() => {
              setFilter(tab.id);
              setVisibleCount(12);
            }}
            className={`px-3 py-1.5 rounded-full text-xs font-bold border transition-all whitespace-nowrap shrink-0 cursor-pointer ${
              filter === tab.id
                ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                : 'bg-white text-slate-600 border-slate-200 hover:border-blue-300'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>
      )}

      {/* Empty State */}
      {displayedItems.length === 0 && (
        <div className="bg-white rounded-3xl border border-slate-200/80 p-8 text-center space-y-3">
          <div className="w-12 h-12 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center mx-auto">
            <Sparkles className="w-6 h-6" />
          </div>
          <div className="space-y-1">
            <h3 className="text-sm font-extrabold text-slate-900">
              {filter === 'posts'
                ? t('feed.emptyPostsTitle')
                : t('feed.emptyAllTitle')}
            </h3>
            <p className="text-xs text-slate-500">
              {filter === 'posts'
                ? t('feed.emptyPostsDesc')
                : t('feed.emptyAllDesc')}
            </p>
          </div>
          <div className="flex items-center justify-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => setIsComposerOpen(true)}
              className="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold cursor-pointer"
            >
              {t('feed.newNoteBtn')}
            </button>
            {filter !== 'posts' && (
              <button
                type="button"
                onClick={onOpenAddRun}
                className="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer"
              >
                {t('feed.logRunBtn')}
              </button>
            )}
          </div>
        </div>
      )}

      {/* Feed Stream */}
      <div className="space-y-4">
        {displayedItems.map(item => {
          if (item.type === 'sponsor_card' && item.data.sponsor) {
            return <NativeSponsorCard key={item.id} sponsor={item.data.sponsor} />;
          }

          if (item.type === 'ai_coaching_tip') {
            const cat = item.data.aiCategory || 'tip';
            const style =
              cat === 'evolution'
                ? {
                    card: 'bg-gradient-to-br from-emerald-50 via-white to-teal-50/70 border-emerald-200/80',
                    iconWrap: 'bg-emerald-100 text-emerald-700',
                    badge: 'bg-emerald-100 text-emerald-800',
                    badgeText: t('feed.aiBadgeEvolution'),
                    Icon: TrendingUp,
                  }
                : cat === 'goal'
                  ? {
                      card: 'bg-gradient-to-br from-blue-50 via-white to-sky-50/80 border-blue-200/80',
                      iconWrap: 'bg-blue-100 text-blue-700',
                      badge: 'bg-blue-100 text-blue-800',
                      badgeText: t('feed.aiBadgeGoal'),
                      Icon: Target,
                    }
                  : cat === 'consistency'
                    ? {
                        card: 'bg-gradient-to-br from-indigo-50 via-white to-blue-50/70 border-indigo-200/80',
                        iconWrap: 'bg-indigo-100 text-indigo-700',
                        badge: 'bg-indigo-100 text-indigo-800',
                        badgeText: t('feed.aiBadgeInsight'),
                        Icon: Sparkles,
                      }
                    : {
                        card: 'bg-gradient-to-br from-violet-50 via-white to-indigo-50/60 border-violet-200/80',
                        iconWrap: 'bg-violet-100 text-violet-700',
                        badge: 'bg-violet-100 text-violet-800',
                        badgeText: t('feed.aiBadgeTip'),
                        Icon: Lightbulb,
                      };
            const TipIcon = style.Icon;

            return (
              <article key={item.id} className={`rounded-3xl border shadow-xs p-4 space-y-3 ${style.card}`}>
                <div className="flex items-start gap-3">
                  <div className={`w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 ${style.iconWrap}`}>
                    <TipIcon className="w-5 h-5" />
                  </div>
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className={`text-[10px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded-full ${style.badge}`}>
                        {style.badgeText}
                      </span>
                      <span className="text-[10px] font-medium text-slate-400">{t('feed.aiAuthor')}</span>
                    </div>
                    <h3 className="text-sm font-extrabold text-slate-900 leading-snug">
                      {item.data.aiTitle}
                    </h3>
                    <p className="text-xs text-slate-600 leading-relaxed">{item.data.aiMessage}</p>
                  </div>
                </div>
                {renderReactionsAndComments(item)}
              </article>
            );
          }

          if (item.type === 'badge_unlocked') {
            const def = BADGE_DEFINITIONS.find(b => b.id === item.data.badgeId);
            const BadgeIcon = def?.icon || Award;
            return (
              <article
                key={item.id}
                className="rounded-3xl border border-amber-200/90 bg-gradient-to-br from-amber-50 via-white to-yellow-50/70 shadow-xs p-4 space-y-3"
              >
                <div className="flex items-center gap-3.5">
                  <div className="w-14 h-14 rounded-2xl bg-gradient-to-tr from-amber-400 to-orange-500 text-white flex items-center justify-center shadow-md shadow-amber-500/20 shrink-0">
                    <BadgeIcon className="w-7 h-7" />
                  </div>
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <span className="inline-block text-[10px] font-extrabold uppercase tracking-wider text-amber-800 bg-amber-100 px-2 py-0.5 rounded-full">
                      {t('feed.badgeUnlocked')}
                    </span>
                    <h3 className="text-sm font-extrabold text-slate-900 truncate">
                      {item.data.badgeTitle}
                    </h3>
                    <p className="text-xs text-slate-600 leading-snug">{item.data.badgeDescription}</p>
                  </div>
                </div>
                <div className="flex items-center justify-between text-[11px] text-slate-500">
                  <span>{t('feed.earnedOn', { date: formatFeedDateLabel(item.createdAt) })}</span>
                  <button
                    type="button"
                    onClick={onOpenBadges}
                    className="font-bold text-amber-700 hover:text-amber-800 cursor-pointer"
                  >
                    {t('feed.seeAll')}
                  </button>
                </div>
                {renderReactionsAndComments(item)}
              </article>
            );
          }

          if (item.type === 'community_post') {
            const rawId = item.id.replace(/^post-/, '');
            const isConfirming = pendingDeletePostId === rawId;
            return (
              <article
                key={item.id}
                className="bg-white rounded-3xl border border-slate-200/80 shadow-xs p-4 space-y-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <AvatarCircle
                      avatarUrl={item.user.avatarUrl}
                      name={item.user.name}
                      onClick={onOpenProfile}
                    />
                    <div className="min-w-0">
                      <p className="text-xs font-extrabold text-slate-900 truncate">
                        {item.user.name}
                      </p>
                      <div className="flex items-center gap-1.5 text-[10px] text-slate-400">
                        <span>{formatFeedDateLabel(item.createdAt)}</span>
                        {item.data.postTag && (
                          <>
                            <span>·</span>
                            <span className="font-bold text-blue-600">
                              {t(`feed.tags.${item.data.postTag}`, { defaultValue: item.data.postTag })}
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDeletePost(item.id)}
                    onBlur={() => setPendingDeletePostId(null)}
                    className={`px-2 py-1 rounded-lg text-[10px] font-bold transition-colors cursor-pointer shrink-0 ${
                      isConfirming
                        ? 'bg-rose-600 text-white'
                        : 'text-slate-300 hover:text-rose-500 hover:bg-rose-50'
                    }`}
                    title={isConfirming ? t('feed.confirmDeletePost') : t('feed.deletePost')}
                  >
                    {isConfirming ? t('feed.confirmBtn') : <Trash2 className="w-3.5 h-3.5" />}
                  </button>
                </div>

                {item.data.postText && (
                  <p className="text-[13px] leading-relaxed text-slate-700 whitespace-pre-line break-words">
                    {item.data.postText}
                  </p>
                )}

                {item.data.photoUrl && (
                  <button
                    type="button"
                    onClick={() =>
                      onOpenLightbox(
                        [
                          {
                            id: item.id,
                            runId: item.id,
                            dataUrl: item.data.photoUrl!,
                            createdAt: Date.now(),
                          },
                        ],
                        0,
                        item.data.postTag
                          ? t(`feed.tags.${item.data.postTag}`, { defaultValue: item.data.postTag })
                          : t('feed.postFallbackTitle')
                      )
                    }
                    className="w-full rounded-2xl overflow-hidden border border-slate-200 block cursor-zoom-in"
                  >
                    <img
                      src={item.data.photoUrl}
                      alt={t('feed.postPhotoAlt')}
                      className="w-full max-h-80 object-cover block"
                      loading="lazy"
                    />
                  </button>
                )}

                {renderReactionsAndComments(item)}
              </article>
            );
          }

          // run_activity card
          const run = item.data.run;
          if (!run) return null;
          const badgeStyle =
            WORKOUT_BADGE_STYLES[run.type] || 'bg-slate-100 text-slate-700 border-slate-200';
          const hasPhoto = Boolean(item.data.photoUrl && item.data.photos?.length);
          const hasPolyline = Boolean(item.data.summaryPolyline);

          return (
            <article
              key={item.id}
              className="bg-white rounded-3xl border border-slate-200/80 shadow-xs p-4 space-y-3"
            >
              {/* Header */}
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <AvatarCircle
                    avatarUrl={item.user.avatarUrl}
                    name={item.user.name}
                    onClick={isItemOwnedByMe(item) ? onOpenProfile : undefined}
                  />
                  <div className="min-w-0">
                    <p className="text-xs font-extrabold text-slate-900 truncate">
                      {item.user.name}
                    </p>
                    <div className="flex items-center gap-1.5 text-[10px] text-slate-400">
                      <span>{formatFeedDateLabel(item.createdAt)}</span>
                      {run.source === 'strava_api' && (
                        <>
                          <span>·</span>
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#FC4C02]/10 border border-[#FC4C02]/25 text-[9.5px] font-black uppercase tracking-wide text-[#FC4C02]">
                            Powered by STRAVA
                          </span>
                        </>
                      )}
                      {run.source === 'gps_live' && (
                        <>
                          <span>·</span>
                          <span className="font-bold text-amber-600">{t('feed.liveGps')}</span>
                        </>
                      )}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {!isItemOwnedByMe(item) && (
                    <button
                      type="button"
                      disabled={togglingFriendId === item.user.id}
                      onClick={() => void handleToggleFriend(item.user.id, item.user.name)}
                      className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold transition-colors cursor-pointer ${
                        isItemAuthorFriend(item)
                          ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                          : 'bg-blue-600 text-white hover:bg-blue-700'
                      }`}
                    >
                      {isItemAuthorFriend(item) ? (
                        <>
                          <UserCheck className="w-3 h-3" />
                          <span>Amigos</span>
                        </>
                      ) : (
                        <>
                          <UserPlus className="w-3 h-3" />
                          <span>Adicionar</span>
                        </>
                      )}
                    </button>
                  )}
                  {isTrailRunForDisplay(run) && (
                    <span className="inline-flex items-center gap-0.5 text-[10px] font-bold px-2 py-0.5 rounded-full border bg-amber-50 text-amber-800 border-amber-200">
                      <Mountain className="w-2.5 h-2.5" />
                      Trail
                    </span>
                  )}
                  <span className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full border ${badgeStyle}`}>
                    {t(`feed.workoutTypes.${run.type}`, { defaultValue: run.type })}
                  </span>
                </div>
              </div>

              {/* Media Body: Photo w/ Metric Overlay, Strava SVG Route Map, or Athletic Metric Hero */}
              {hasPhoto ? (
                <button
                  type="button"
                  onClick={() =>
                    onOpenLightbox(
                      item.data.photos!,
                      0,
                      `${formatFeedDistance(run.distance)} km · ${t(`feed.workoutTypes.${run.type}`, { defaultValue: run.type })}`,
                      run.id
                    )
                  }
                  className="relative w-full rounded-2xl overflow-hidden border border-slate-200 block group cursor-zoom-in text-left"
                >
                  <img
                    src={item.data.photoUrl}
                    alt={t('feed.runPhotoAlt', { dist: formatFeedDistance(run.distance) })}
                    className="w-full h-56 object-cover block group-hover:scale-[1.02] transition-transform duration-300"
                    loading="lazy"
                  />
                  <div className="absolute inset-x-0 bottom-0 h-28 bg-gradient-to-t from-slate-950/90 via-slate-950/45 to-transparent" />
                  {(item.data.photoCount || 0) > 1 && (
                    <span className="absolute top-2.5 right-2.5 px-2 py-0.5 rounded-full bg-slate-900/70 backdrop-blur-xs text-white text-[10px] font-bold">
                      {t('feed.morePhotos', { count: (item.data.photoCount || 1) - 1 })}
                    </span>
                  )}
                  <div className="absolute inset-x-0 bottom-0 p-3 flex items-end justify-between gap-2 text-white">
                    <div>
                      <span className="block text-[9px] uppercase font-bold tracking-wider text-slate-300">{t('feed.dist')}</span>
                      <span className="text-lg font-black leading-tight tabular-nums">
                        {formatFeedDistance(run.distance)} <span className="text-xs font-bold text-slate-200">km</span>
                      </span>
                    </div>
                    <div>
                      <span className="block text-[9px] uppercase font-bold tracking-wider text-slate-300">{t('feed.time')}</span>
                      <span className="text-sm font-extrabold leading-tight tabular-nums">{item.data.timeFormatted}</span>
                    </div>
                    <div>
                      <span className="block text-[9px] uppercase font-bold tracking-wider text-slate-300">{t('feed.pace')}</span>
                      <span className="text-sm font-extrabold leading-tight tabular-nums text-sky-300">{item.data.paceFormatted}</span>
                    </div>
                    {typeof run.elevationGain === 'number' && run.elevationGain > 0 && (
                      <div>
                        <span className="block text-[9px] uppercase font-bold tracking-wider text-slate-300">D+</span>
                        <span className="text-sm font-extrabold leading-tight tabular-nums text-emerald-300">+{Math.round(run.elevationGain)}m</span>
                      </div>
                    )}
                  </div>
                </button>
              ) : hasPolyline ? (
                <RunRouteMapPreview
                  encodedPolyline={item.data.summaryPolyline!}
                  distance={run.distance}
                  timeFormatted={item.data.timeFormatted}
                  paceFormatted={item.data.paceFormatted}
                  elevationGain={run.elevationGain}
                />
              ) : (
                <div className="rounded-2xl bg-gradient-to-br from-slate-900 via-blue-950 to-slate-900 p-4 text-white grid grid-cols-3 gap-2">
                  <div>
                    <span className="block text-[9px] uppercase font-bold tracking-wider text-slate-400">{t('feed.dist')}</span>
                    <span className="text-xl font-black leading-tight tabular-nums">
                      {formatFeedDistance(run.distance)}
                    </span>
                    <span className="text-[11px] font-bold text-slate-300 ml-0.5">km</span>
                  </div>
                  <div className="border-l border-white/10 pl-3">
                    <span className="block text-[9px] uppercase font-bold tracking-wider text-slate-400">{t('feed.time')}</span>
                    <span className="text-base font-extrabold leading-tight tabular-nums">
                      {item.data.timeFormatted}
                    </span>
                  </div>
                  <div className="border-l border-white/10 pl-3">
                    <span className="block text-[9px] uppercase font-bold tracking-wider text-slate-400">{t('feed.pace')}</span>
                    <span className="text-base font-extrabold leading-tight tabular-nums text-sky-300">
                      {item.data.paceFormatted}
                    </span>
                  </div>
                </div>
              )}

              {/* Run Notes & Quick Metrics */}
              {(run.notes || (!hasPhoto && !hasPolyline && typeof run.elevationGain === 'number' && run.elevationGain > 0)) && (
                <div className="space-y-1.5">
                  {run.notes && (
                    <p className="text-xs text-slate-600 leading-relaxed line-clamp-3">
                      {run.notes}
                    </p>
                  )}
                  {!hasPhoto && !hasPolyline && typeof run.elevationGain === 'number' && run.elevationGain > 0 && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full">
                      <Mountain className="w-3 h-3" />+{Math.round(run.elevationGain)} m D+
                    </span>
                  )}
                </div>
              )}

              {/* Quick Actions */}
              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onSelectRun(run)}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-200 text-xs font-bold transition-colors cursor-pointer"
                  >
                    <ListOrdered className="w-3.5 h-3.5" />
                    <span>{t('feed.detailsBtn')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onShareRun(run)}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 text-xs font-bold transition-colors cursor-pointer"
                  >
                    <Share2 className="w-3.5 h-3.5" />
                    <span>{t('feed.shareCardBtn')}</span>
                  </button>
                </div>
                {onGenerateWorkoutPlan && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => onGenerateWorkoutPlan(run, 'trail')}
                      className="inline-flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-[11px] font-bold transition-colors cursor-pointer"
                    >
                      <span>⛰️</span>
                      <span className="truncate">Gerar Planilha/Instrução Trail</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onGenerateWorkoutPlan(run, 'run')}
                      className="inline-flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 text-[11px] font-bold transition-colors cursor-pointer"
                    >
                      <span>🏃</span>
                      <span className="truncate">Gerar Planilha/Instrução Run</span>
                    </button>
                  </div>
                )}
              </div>

              {renderReactionsAndComments(item)}
            </article>
          );
        })}
      </div>

      {/* Pagination */}
      {filteredItems.length > visibleCount && (
        <button
          type="button"
          onClick={() => setVisibleCount(prev => prev + 12)}
          className="w-full py-3 rounded-2xl bg-white hover:bg-slate-50 border border-slate-200 text-xs font-bold text-slate-700 transition-colors cursor-pointer flex items-center justify-center gap-1.5"
        >
          <Check className="w-3.5 h-3.5 text-blue-600" />
          <span>{t('feed.loadMore', { count: filteredItems.length - visibleCount })}</span>
        </button>
      )}

      {/* Modal: Meus Amigos Persistidos no Banco */}
      {showFriendsModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in"
          onClick={() => setShowFriendsModal(false)}
        >
          <div
            className="bg-white rounded-t-3xl sm:rounded-3xl max-w-sm w-full p-5 space-y-4 shadow-2xl border border-slate-200/80"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                <UserCheck className="w-4 h-4 text-emerald-600" />
                <span>Meus Amigos ({friendsList.length})</span>
              </h3>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => {
                    void fetchMyFriends().then((res) => {
                      if (res.ok) {
                        setFriendIds(res.friendIds);
                        setFriendsList(res.friends);
                      }
                    });
                  }}
                  className="p-1.5 text-slate-400 hover:text-blue-600 rounded-xl cursor-pointer"
                  aria-label="Atualizar lista de amigos"
                  title="Atualizar"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setShowFriendsModal(false)}
                  className="p-1.5 text-slate-400 hover:text-slate-700 rounded-xl cursor-pointer"
                  aria-label="Fechar"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="space-y-2 max-h-72 overflow-y-auto pr-0.5">
              {friendsList.length === 0 ? (
                <div className="text-center py-6 space-y-2">
                  <p className="text-xs text-slate-500 leading-relaxed">
                    Você ainda não adicionou nenhum amigo. Use a busca de atletas para encontrar corredores e adicioná-los!
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setShowFriendsModal(false);
                      setIsSearchOpen(true);
                      setSearchRefreshTick((t) => t + 1);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer"
                  >
                    <Search className="w-3.5 h-3.5" />
                    <span>Buscar atletas</span>
                  </button>
                </div>
              ) : (
                friendsList.map((friend) => {
                  const busy = togglingFriendId === friend.id;
                  return (
                    <div
                      key={friend.id}
                      className="flex items-center justify-between gap-2 p-2.5 rounded-2xl bg-slate-50 border border-slate-100"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setShowFriendsModal(false);
                          void handleOpenAthleteFeed(friend.id);
                        }}
                        className="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer"
                      >
                        <AvatarCircle
                          avatarUrl={friend.avatarUrl}
                          name={friend.name}
                          size="sm"
                        />
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-slate-800 truncate">
                            {friend.name}
                          </p>
                          <p className="text-[10px] text-slate-400">
                            {friend.runsCount}{' '}
                            {friend.runsCount === 1 ? 'corrida sincronizada' : 'corridas sincronizadas'}
                          </p>
                        </div>
                      </button>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            setShowFriendsModal(false);
                            void handleOpenAthleteFeed(friend.id);
                          }}
                          className="px-2 py-1 rounded-xl bg-white border border-slate-200 hover:bg-slate-100 text-[11px] font-bold text-slate-700 cursor-pointer"
                        >
                          Ver Feed
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleToggleFriend(friend.id, friend.name)}
                          className="px-2 py-1 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-[11px] font-bold cursor-pointer disabled:opacity-60"
                          title="Remover amigo"
                        >
                          {busy ? <Loader2 className="w-3 h-3 animate-spin" /> : 'Remover'}
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal: Quem Visualizou Seu Feed */}
      {showViewsModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in"
          onClick={() => setShowViewsModal(false)}
        >
          <div
            className="bg-white rounded-t-3xl sm:rounded-3xl max-w-sm w-full p-5 space-y-4 shadow-2xl border border-slate-200/80"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                <Eye className="w-4 h-4 text-blue-600" />
                <span>Quem viu seu feed</span>
              </h3>
              <button
                type="button"
                onClick={() => setShowViewsModal(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-xl cursor-pointer"
                aria-label="Fechar"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2 max-h-72 overflow-y-auto pr-0.5">
              {viewsList.length === 0 ? (
                <p className="text-xs text-slate-400 text-center py-6">
                  Nenhuma visualização registrada ainda.
                </p>
              ) : (
                viewsList.map((viewer, idx) => {
                  const isFriendNow = friendIds.includes(viewer.viewerId);
                  return (
                    <div
                      key={`${viewer.viewerId}-${idx}`}
                      className="flex items-center justify-between gap-2 p-2.5 rounded-2xl bg-slate-50 border border-slate-100"
                    >
                      <button
                        type="button"
                        onClick={() => void handleOpenAthleteFeed(viewer.viewerId)}
                        className="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer"
                      >
                        <AvatarCircle
                          avatarUrl={viewer.viewerAvatarUrl}
                          name={viewer.viewerName}
                          size="sm"
                        />
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-slate-800 truncate">
                            {viewer.viewerName}
                          </p>
                          <p className="text-[10px] text-slate-400">
                            {formatFeedDateLabel(viewer.viewedAt)}
                          </p>
                        </div>
                      </button>
                      <button
                        type="button"
                        disabled={togglingFriendId === viewer.viewerId}
                        onClick={() => void handleToggleFriend(viewer.viewerId, viewer.viewerName)}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-[11px] font-bold shrink-0 cursor-pointer ${
                          isFriendNow
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            : 'bg-blue-600 text-white hover:bg-blue-700'
                        }`}
                      >
                        {isFriendNow ? (
                          <>
                            <UserCheck className="w-3 h-3" />
                            <span>Amigos</span>
                          </>
                        ) : (
                          <>
                            <UserPlus className="w-3 h-3" />
                            <span>Adicionar</span>
                          </>
                        )}
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal: Notificações Sociais em Tempo Real */}
      {showNotificationsModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in"
          onClick={() => setShowNotificationsModal(false)}
        >
          <div
            className="bg-white rounded-t-3xl sm:rounded-3xl max-w-sm w-full p-5 space-y-4 shadow-2xl border border-slate-200/80"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                <Bell className="w-4 h-4 text-blue-600" />
                <span>Notificações sociais</span>
              </h3>
              <div className="flex items-center gap-2">
                {unreadNotificationsCount > 0 && (
                  <button
                    type="button"
                    onClick={() => void handleMarkAllNotificationsRead()}
                    className="text-[11px] font-bold text-blue-600 hover:text-blue-700 cursor-pointer"
                  >
                    Marcar lidas
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowNotificationsModal(false)}
                  className="p-1.5 text-slate-400 hover:text-slate-700 rounded-xl cursor-pointer"
                  aria-label="Fechar"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="space-y-2 max-h-72 overflow-y-auto pr-0.5">
              {notifications.length === 0 ? (
                <p className="text-xs text-slate-400 text-center py-6">
                  Você será notificado em tempo real quando alguém adicionar você como amigo ou visualizar seu feed.
                </p>
              ) : (
                notifications.map((notif) => {
                  const isUnread = !notif.readAt;
                  const isFriendNow = friendIds.includes(notif.actorUserId);
                  return (
                    <div
                      key={notif.id}
                      className={`flex items-center justify-between gap-2.5 p-2.5 rounded-2xl border ${
                        isUnread
                          ? 'bg-blue-50/60 border-blue-200/80'
                          : 'bg-slate-50 border-slate-100'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => void handleOpenAthleteFeed(notif.actorUserId)}
                        className="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer"
                      >
                        <AvatarCircle
                          avatarUrl={notif.actorAvatarUrl}
                          name={notif.actorName}
                          size="sm"
                        />
                        <div className="min-w-0">
                          <p className="text-xs text-slate-800 leading-snug">
                            <span className="font-extrabold">{notif.actorName}</span>{' '}
                            {notif.type === 'friend_added'
                              ? 'adicionou você como amigo.'
                              : 'visualizou seu feed.'}
                          </p>
                          <p className="text-[10px] text-slate-400 mt-0.5">
                            {formatFeedDateLabel(notif.createdAt)}
                          </p>
                        </div>
                      </button>

                      {notif.type === 'friend_added' && !isFriendNow && (
                        <button
                          type="button"
                          disabled={togglingFriendId === notif.actorUserId}
                          onClick={() =>
                            void handleToggleFriend(notif.actorUserId, notif.actorName)
                          }
                          className="px-2.5 py-1 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-bold shrink-0 cursor-pointer"
                        >
                          Adicionar
                        </button>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
