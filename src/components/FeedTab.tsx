/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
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
} from 'lucide-react';
import type { Run, UserProfile } from '../App';
import { compressImageToDataUrl, type RunPhoto } from '../utils/photoStore';
import { getAthleteInitials } from '../utils/athleteProfile';
import { BADGE_DEFINITIONS } from './BadgesModal';
import type { SponsorItem } from '../data/sponsors';
import {
  buildHybridFeedItems,
  decodePolylineToSvgPath,
  emptyReactions,
  formatFeedDateLabel,
  formatFeedDistance,
  isTrailRunForDisplay,
  loadCommunityPosts,
  loadFeedInteractions,
  saveCommunityPosts,
  saveFeedInteractions,
  type CommunityPostRecord,
  type FeedComment,
  type FeedInteractionsMap,
  type FeedItem,
  type FeedReactionKey,
} from '../utils/feed';

export interface FeedTabProps {
  runs: Run[];
  photosByRun: Record<string, RunPhoto[]>;
  userProfile: UserProfile;
  athleteName: string;
  athleteAvatarUrl?: string | null;
  monthlyGoal: number;
  weeklyGoal: number;
  monthKm: number;
  weekKm: number;
  monthElevation: number;
  unlockedBadges: Record<string, string>;
  onSelectRun: (run: Run) => void;
  onShareRun: (run: Run) => void;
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
  Trail: 'bg-stone-100 text-amber-800 border-amber-300',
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
  const phoneDigits = sanitizeDigits(sponsor.contact?.phoneRaw);
  const instagramHandle = (sponsor.contact?.instagram || '').replace(/^@/, '').trim();
  const hasSite = isSafeHttpUrl(sponsor.url);

  return (
    <article className="bg-white rounded-3xl border border-slate-200/80 shadow-xs p-4 space-y-3">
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
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-[11px] font-bold bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-200 transition-colors"
            >
              <Phone className="w-3 h-3" />
              <span>{sponsor.contact?.phoneDisplay || t('feed.callLabel')}</span>
            </a>
            <a
              href={`https://wa.me/${phoneDigits}`}
              target="_blank"
              rel="noopener noreferrer"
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
  monthlyGoal,
  weeklyGoal,
  monthKm,
  weekKm,
  monthElevation,
  unlockedBadges,
  onSelectRun,
  onShareRun,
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

  const filteredItems = useMemo(() => {
    if (filter === 'all') return allItems;
    if (filter === 'runs') return allItems.filter(i => i.type === 'run_activity');
    if (filter === 'ai') return allItems.filter(i => i.type === 'ai_coaching_tip');
    if (filter === 'badges') return allItems.filter(i => i.type === 'badge_unlocked');
    return allItems.filter(i => i.type === 'community_post');
  }, [allItems, filter]);

  const displayedItems = useMemo(
    () => filteredItems.slice(0, visibleCount),
    [filteredItems, visibleCount]
  );

  const handleToggleReaction = (itemId: string, key: FeedReactionKey) => {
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
  };

  const handleAddComment = (itemId: string) => {
    const trimmed = commentDraft.trim();
    if (!trimmed) return;
    const newComment: FeedComment = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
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
  };

  const handleDeleteComment = (itemId: string, commentId: string) => {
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
                  onClick={() => handleToggleReaction(item.id, meta.key)}
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-full text-[11px] font-bold border transition-all active:scale-95 cursor-pointer ${
                    isActive
                      ? 'bg-blue-50 border-blue-300 text-blue-700 shadow-2xs'
                      : 'bg-slate-50 border-slate-200/80 text-slate-600 hover:bg-slate-100'
                  }`}
                  title={reactionLabel}
                  aria-pressed={isActive}
                >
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
                    <button
                      type="button"
                      onClick={() => handleDeleteComment(item.id, comment.id)}
                      className="text-slate-300 hover:text-rose-500 transition-colors p-0.5 cursor-pointer shrink-0"
                      title={t('feed.removeNote')}
                      aria-label={t('feed.removeNote')}
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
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
      {/* Top Stories / Highlights Strip */}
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

      {/* Filter Strip */}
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
                    onClick={onOpenProfile}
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
                          <span className="font-bold text-orange-600">Strava</span>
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
    </div>
  );
}
