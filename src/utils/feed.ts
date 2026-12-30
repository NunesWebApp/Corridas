/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { Run, UserProfile } from '../App';
import type { RunPhoto } from './photoStore';
import { BADGE_DEFINITIONS } from '../components/BadgesModal';
import { SPONSORS, type SponsorItem } from '../data/sponsors';
import { getOrCreateInstallationId } from './offlineSync';
import { auth } from '../lib/firebase';

export type FeedItemType =
  | 'run_activity'
  | 'badge_unlocked'
  | 'ai_coaching_tip'
  | 'sponsor_card'
  | 'community_post';

export type FeedReactionKey = 'fire' | 'lightning' | 'muscle' | 'run';

export interface FeedComment {
  id: string;
  authorId?: string;
  authorName: string;
  authorAvatarUrl?: string;
  text: string;
  createdAt: string;
}

export interface FeedItemReactions {
  fire: number;
  lightning: number;
  muscle: number;
  run: number;
  userReactedWith?: FeedReactionKey;
}

export interface FeedItemInteraction {
  reactions: FeedItemReactions;
  comments: FeedComment[];
}

export type FeedInteractionsMap = Record<string, FeedItemInteraction>;

export interface CommunityPostRecord {
  id: string;
  text: string;
  photoDataUrl?: string;
  tag?: 'Treino' | 'Superação' | 'Dica' | 'Prova';
  createdAt: string; // ISO string
}

export interface FeedItem {
  id: string;
  type: FeedItemType;
  createdAt: string; // YYYY-MM-DD or ISO timestamp
  user: {
    id: string;
    name: string;
    avatarUrl?: string;
  };
  data: {
    runId?: string;
    run?: Run;
    workoutType?: Run['type'];
    distance?: number;
    paceFormatted?: string;
    timeFormatted?: string;
    elevationGain?: number;
    photoUrl?: string;
    photoCount?: number;
    photos?: RunPhoto[];
    summaryPolyline?: string;
    notes?: string;
    source?: Run['source'];
    badgeId?: string;
    badgeTitle?: string;
    badgeDescription?: string;
    aiCategory?: 'evolution' | 'goal' | 'consistency' | 'tip';
    aiTitle?: string;
    aiMessage?: string;
    sponsorId?: string;
    sponsor?: SponsorItem;
    postTag?: CommunityPostRecord['tag'];
    postText?: string;
  };
  reactions: FeedItemReactions;
  comments: FeedComment[];
  commentsCount: number;
}

export const FEED_POSTS_STORAGE_KEY = 'corridas_de_rua_feed_posts_v1';
export const FEED_INTERACTIONS_STORAGE_KEY = 'corridas_de_rua_feed_interactions_v1';

export function emptyReactions(): FeedItemReactions {
  return { fire: 0, lightning: 0, muscle: 0, run: 0 };
}

export function isSafeFeedImageUrl(url: unknown): url is string {
  if (typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(trimmed)) return true;
  if (/^https?:\/\//i.test(trimmed)) return true;
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) return true;
  return false;
}

export function isTrailRunForDisplay(run: Run): boolean {
  const distanceKm = typeof run.distance === 'number' ? run.distance : 0;
  const elevation = typeof run.elevationGain === 'number' ? run.elevationGain : 0;
  const hasElevation = elevation >= 100 && (distanceKm > 0 ? elevation / distanceKm >= 15 : true);
  const rawType = String(run.type || '');
  const notesNormalized = String(run.notes || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  return (
    rawType.toLowerCase() === 'trail' ||
    hasElevation ||
    /\b(trail|trilha|montanha|serra|morro|subida|skyrun|mountain)\b/.test(notesNormalized)
  );
}

export function loadCommunityPosts(): CommunityPostRecord[] {
  try {
    const raw = localStorage.getItem(FEED_POSTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (p): p is CommunityPostRecord =>
          Boolean(p) &&
          typeof p.id === 'string' &&
          typeof p.text === 'string' &&
          typeof p.createdAt === 'string'
      )
      .map(p => ({
        ...p,
        ...(p.photoDataUrl && isSafeFeedImageUrl(p.photoDataUrl)
          ? { photoDataUrl: p.photoDataUrl }
          : { photoDataUrl: undefined }),
      }));
  } catch {
    return [];
  }
}

export function saveCommunityPosts(posts: CommunityPostRecord[]): boolean {
  try {
    localStorage.setItem(FEED_POSTS_STORAGE_KEY, JSON.stringify(posts.slice(0, 40)));
    return true;
  } catch {
    return false;
  }
}

export function loadFeedInteractions(): FeedInteractionsMap {
  try {
    const raw = localStorage.getItem(FEED_INTERACTIONS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const sanitized: FeedInteractionsMap = {};
    for (const [key, entry] of Object.entries(parsed)) {
      if (!entry || typeof entry !== 'object') continue;
      const e = entry as FeedItemInteraction;
      sanitized[key] = {
        reactions: e.reactions && typeof e.reactions === 'object' ? e.reactions : emptyReactions(),
        comments: Array.isArray(e.comments)
          ? e.comments
              .filter(c => c && typeof c.id === 'string' && typeof c.text === 'string')
              .map(c => ({
                ...c,
                ...(c.authorAvatarUrl && isSafeFeedImageUrl(c.authorAvatarUrl)
                  ? { authorAvatarUrl: c.authorAvatarUrl }
                  : { authorAvatarUrl: undefined }),
              }))
          : [],
      };
    }
    return sanitized;
  } catch {
    return {};
  }
}

export function saveFeedInteractions(map: FeedInteractionsMap): void {
  try {
    localStorage.setItem(FEED_INTERACTIONS_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore storage quota errors gracefully
  }
}

export function getFeedActorIdSync(): string {
  const fbUser = auth.currentUser;
  if (fbUser?.uid) {
    return `fb:${fbUser.uid}`;
  }
  const instId = getOrCreateInstallationId();
  return instId ? `inst:${instId}` : 'anon-local';
}

async function buildFeedRequestContext(explicitUserId?: string): Promise<{
  actorId: string;
  headers: Record<string, string>;
}> {
  const headers: Record<string, string> = {};
  try {
    await auth.authStateReady();
    const fbUser = auth.currentUser;
    if (fbUser) {
      const token = await fbUser.getIdToken();
      headers['Authorization'] = `Bearer ${token}`;
      return { actorId: `fb:${fbUser.uid}`, headers };
    }
  } catch {
    // Fall back to installation ID if Firebase Auth is not active
  }
  const fallbackId = explicitUserId || getFeedActorIdSync();
  return { actorId: fallbackId, headers };
}

interface RemoteInteractionsResponse {
  reactions?: Array<{ feed_item_id: string; reaction_type: string; count: number }>;
  comments?: Array<{
    id: string;
    feed_item_id: string;
    author_id?: string;
    author_name: string;
    author_avatar_url?: string | null;
    text: string;
    created_at: string;
  }>;
  userReactions?: Array<{ feed_item_id: string; reaction_type: string }>;
  offline?: boolean;
}

const VALID_REACTION_KEYS: ReadonlySet<string> = new Set(['fire', 'lightning', 'muscle', 'run']);

/**
 * Loads aggregated feed reactions and comments from the backend API,
 * updating the localStorage cache and falling back to local cache when offline.
 */
export async function fetchRemoteFeedInteractions(
  feedItemId?: string
): Promise<FeedInteractionsMap> {
  try {
    const { actorId, headers } = await buildFeedRequestContext();
    const params = new URLSearchParams();
    if (feedItemId) params.set('feedItemId', feedItemId);
    if (!headers['Authorization'] && actorId) {
      params.set('userId', actorId);
    }
    const qs = params.toString();
    const resp = await fetch(`/api/feed/interactions${qs ? `?${qs}` : ''}`, {
      headers,
      credentials: 'include',
    });
    if (!resp.ok) return loadFeedInteractions();

    const data = (await resp.json()) as RemoteInteractionsResponse;
    if (data.offline) return loadFeedInteractions();

    const map: FeedInteractionsMap = {};

    for (const r of data.reactions || []) {
      if (!r?.feed_item_id || !VALID_REACTION_KEYS.has(r.reaction_type)) continue;
      if (!map[r.feed_item_id]) {
        map[r.feed_item_id] = { reactions: emptyReactions(), comments: [] };
      }
      map[r.feed_item_id].reactions[r.reaction_type as FeedReactionKey] = Number(r.count) || 0;
    }

    for (const ur of data.userReactions || []) {
      if (!ur?.feed_item_id || !VALID_REACTION_KEYS.has(ur.reaction_type)) continue;
      if (!map[ur.feed_item_id]) {
        map[ur.feed_item_id] = { reactions: emptyReactions(), comments: [] };
      }
      map[ur.feed_item_id].reactions.userReactedWith = ur.reaction_type as FeedReactionKey;
    }

    for (const c of data.comments || []) {
      if (!c?.feed_item_id || !c.id || !c.text) continue;
      if (!map[c.feed_item_id]) {
        map[c.feed_item_id] = { reactions: emptyReactions(), comments: [] };
      }
      map[c.feed_item_id].comments.push({
        id: c.id,
        authorId: c.author_id || undefined,
        authorName: c.author_name || 'Atleta',
        authorAvatarUrl:
          c.author_avatar_url && isSafeFeedImageUrl(c.author_avatar_url)
            ? c.author_avatar_url
            : undefined,
        text: c.text,
        createdAt: c.created_at || new Date().toISOString(),
      });
    }

    saveFeedInteractions(map);
    return map;
  } catch {
    return loadFeedInteractions();
  }
}

export async function sendRemoteReaction(
  feedItemId: string,
  reactionKey: FeedReactionKey,
  userId?: string
): Promise<boolean> {
  try {
    const { actorId, headers } = await buildFeedRequestContext(userId);
    const resp = await fetch('/api/feed/react', {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ feedItemId, reactionType: reactionKey, userId: actorId }),
    });
    return resp.ok;
  } catch {
    return false;
  }
}

export async function sendRemoteComment(
  feedItemId: string,
  comment: FeedComment,
  authorId?: string
): Promise<boolean> {
  try {
    const { actorId, headers } = await buildFeedRequestContext(authorId);
    const resp = await fetch('/api/feed/comment', {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({
        id: comment.id,
        feedItemId,
        authorId: actorId,
        authorName: comment.authorName,
        authorAvatarUrl: comment.authorAvatarUrl,
        text: comment.text,
      }),
    });
    return resp.ok;
  } catch {
    return false;
  }
}

export async function deleteRemoteComment(
  commentId: string,
  authorId?: string
): Promise<boolean> {
  try {
    const { actorId, headers } = await buildFeedRequestContext(authorId);
    const qs = headers['Authorization'] ? '' : `?authorId=${encodeURIComponent(actorId)}`;
    const resp = await fetch(`/api/feed/comment/${encodeURIComponent(commentId)}${qs}`, {
      method: 'DELETE',
      headers,
      credentials: 'include',
    });
    return resp.ok;
  } catch {
    return false;
  }
}

export function formatFeedPace(secondsPerKm: number): string {
  if (!secondsPerKm || !Number.isFinite(secondsPerKm) || secondsPerKm <= 0) return "--'--\"";
  const rounded = Math.round(secondsPerKm);
  const mins = Math.floor(rounded / 60);
  const secs = rounded % 60;
  return `${mins}'${String(secs).padStart(2, '0')}"`;
}

export function formatFeedTime(totalSeconds: number): string {
  if (!totalSeconds || !Number.isFinite(totalSeconds) || totalSeconds <= 0) return '00:00';
  const rounded = Math.round(totalSeconds);
  const hrs = Math.floor(rounded / 3600);
  const mins = Math.floor((rounded % 3600) / 60);
  const secs = rounded % 60;
  if (hrs > 0) {
    return `${hrs}h${String(mins).padStart(2, '0')}m`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function formatFeedDistance(km: number): string {
  if (!km || !Number.isFinite(km)) return '0,0';
  return km >= 100 ? km.toFixed(0) : km.toFixed(km % 1 === 0 ? 1 : 2).replace('.', ',');
}

export function formatFeedDateLabel(dateStr: string): string {
  const now = new Date();
  const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  const yestStr = `${yesterday.getFullYear()}-${String(yesterday.getMonth() + 1).padStart(2, '0')}-${String(yesterday.getDate()).padStart(2, '0')}`;

  const datePart = dateStr.slice(0, 10);
  if (datePart === todayStr) {
    if (dateStr.length > 10 && dateStr.includes('T')) {
      const dt = new Date(dateStr);
      if (!isNaN(dt.getTime())) {
        return `Hoje · ${String(dt.getHours()).padStart(2, '0')}:${String(dt.getMinutes()).padStart(2, '0')}`;
      }
    }
    return 'Hoje';
  }
  if (datePart === yestStr) return 'Ontem';

  const parts = datePart.split('-').map(Number);
  if (parts.length !== 3 || parts.some(isNaN)) return datePart;
  const d = new Date(parts[0], parts[1] - 1, parts[2]);
  const months = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  return `${d.getDate()} ${months[d.getMonth()]}${parts[0] !== now.getFullYear() ? ` ${parts[0]}` : ''}`;
}

/**
 * Decodes a Google Encoded Polyline string into raw [lat, lng] coordinates.
 */
export function decodePolylineCoords(encoded: string | undefined): Array<[number, number]> {
  if (!encoded || encoded.length < 4) return [];

  const coords: Array<[number, number]> = [];
  let index = 0;
  let lat = 0;
  let lng = 0;

  while (index < encoded.length) {
    let result = 0;
    let shift = 0;
    let b: number;
    do {
      if (index >= encoded.length) break;
      b = encoded.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20);
    const dlat = (result & 1) !== 0 ? ~(result >> 1) : result >> 1;
    lat += dlat;

    result = 0;
    shift = 0;
    do {
      if (index >= encoded.length) break;
      b = encoded.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20);
    const dlng = (result & 1) !== 0 ? ~(result >> 1) : result >> 1;
    lng += dlng;

    coords.push([lat / 1e5, lng / 1e5]);
  }

  return coords;
}

/**
 * Decodes a Google Encoded Polyline string into normalized SVG coordinates
 * so Strava routes render crisply offline with zero external map API keys.
 */
export function decodePolylineToSvgPath(
  encoded: string | undefined,
  width: number,
  height: number,
  padding = 16
): { path: string; start: { x: number; y: number }; end: { x: number; y: number } } | null {
  const coords = decodePolylineCoords(encoded);
  if (coords.length < 2) return null;

  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLng = Infinity;
  let maxLng = -Infinity;

  for (const [cLat, cLng] of coords) {
    if (cLat < minLat) minLat = cLat;
    if (cLat > maxLat) maxLat = cLat;
    if (cLng < minLng) minLng = cLng;
    if (cLng > maxLng) maxLng = cLng;
  }

  const latSpan = maxLat - minLat || 0.0001;
  const lngSpan = maxLng - minLng || 0.0001;
  const availW = Math.max(10, width - padding * 2);
  const availH = Math.max(10, height - padding * 2);

  // Preserve aspect ratio using cosine correction at mid latitude
  const midLatRad = ((minLat + maxLat) / 2) * (Math.PI / 180);
  const cosLat = Math.max(0.2, Math.cos(midLatRad));
  const scaledLngSpan = lngSpan * cosLat;
  const scale = Math.min(availW / scaledLngSpan, availH / latSpan);

  const drawnW = scaledLngSpan * scale;
  const drawnH = latSpan * scale;
  const offsetX = padding + (availW - drawnW) / 2;
  const offsetY = padding + (availH - drawnH) / 2;

  const points = coords.map(([cLat, cLng]) => ({
    x: Number((offsetX + (cLng - minLng) * cosLat * scale).toFixed(1)),
    y: Number((offsetY + (maxLat - cLat) * scale).toFixed(1)),
  }));

  const path = points.map((p, idx) => `${idx === 0 ? 'M' : 'L'}${p.x},${p.y}`).join(' ');
  return {
    path,
    start: points[0],
    end: points[points.length - 1],
  };
}

interface BuildInsightsArgs {
  runs: Run[];
  userProfile: UserProfile;
  monthlyGoal: number;
  weeklyGoal: number;
  monthKm: number;
  weekKm: number;
  monthElevation: number;
  athleteName: string;
  athleteAvatarUrl?: string | null;
}

function buildCoachingTipsByLevel(levelRaw: string): Array<{ id: string; title: string; message: string }> {
  const level = (levelRaw || '').toLowerCase();
  if (level.includes('inici')) {
    return [
      {
        id: 'tip-ini-cadence',
        title: 'Dica: Ritmo confortável primeiro',
        message:
          'Nos treinos leves, mantenha um ritmo em que consiga falar frases curtas sem ofegar. Essa base aeróbica evita lesões e acelera sua evolução.',
      },
      {
        id: 'tip-ini-recovery',
        title: 'Dica: Recuperação faz parte do treino',
        message:
          'Dormir bem e alternar dias de corrida com descanso ou fortalecimento ajuda tendões e músculos a se adaptarem com segurança.',
      },
    ];
  }
  if (level.includes('avan')) {
    return [
      {
        id: 'tip-adv-polar',
        title: 'Dica: Distribuição polarizada',
        message:
          'Mantenha cerca de 80% do volume semanal em zona aeróbica confortável para chegar inteiro e mais rápido nas sessões de tiros e ritmo.',
      },
      {
        id: 'tip-adv-carb',
        title: 'Dica: Combustível nos longões',
        message:
          'Em treinos acima de 70 minutos, teste reposição de carboidratos (30–60g/h) e eletrólitos para preparar o estômago para dias de prova.',
      },
    ];
  }
  return [
    {
      id: 'tip-int-cadence',
      title: 'Dica: Economia de passada',
      message:
        'Aumentar levemente a cadência (cerca de 5%) ajuda a aterrissar mais próximo do centro de gravidade, reduzindo impacto nos joelhos e melhorando o pace.',
    },
    {
      id: 'tip-int-hydration',
      title: 'Dica: Hidratação pós-treino',
      message:
        'Nos primeiros 30 minutos após treinos longos ou quentes, combine água com uma fonte de carboidrato e proteína para acelerar a recuperação muscular.',
    },
  ];
}

function buildAiInsightItems(args: BuildInsightsArgs): Omit<FeedItem, 'reactions' | 'comments' | 'commentsCount'>[] {
  const {
    runs,
    userProfile,
    monthlyGoal,
    weeklyGoal,
    monthKm,
    weekKm,
    monthElevation,
    athleteName,
    athleteAvatarUrl,
  } = args;

  const items: Omit<FeedItem, 'reactions' | 'comments' | 'commentsCount'>[] = [];
  const now = new Date();
  const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const monthsPt = [
    'janeiro',
    'fevereiro',
    'março',
    'abril',
    'maio',
    'junho',
    'julho',
    'agosto',
    'setembro',
    'outubro',
    'novembro',
    'dezembro',
  ];

  // 1. Pace evolution over last 21 days vs previous 21 days
  const todayMs = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const DAY_MS = 24 * 60 * 60 * 1000;
  let recentKm = 0;
  let recentSec = 0;
  let recentCount = 0;
  let prevKm = 0;
  let prevSec = 0;
  let prevCount = 0;

  for (const r of runs) {
    const parts = r.date.split('-').map(Number);
    if (parts.length !== 3 || parts.some(isNaN)) continue;
    const diffDays = (todayMs - new Date(parts[0], parts[1] - 1, parts[2]).getTime()) / DAY_MS;
    if (diffDays >= 0 && diffDays < 21) {
      recentKm += r.distance;
      recentSec += r.timeSeconds;
      recentCount++;
    } else if (diffDays >= 21 && diffDays < 42) {
      prevKm += r.distance;
      prevSec += r.timeSeconds;
      prevCount++;
    }
  }

  if (recentCount >= 2 && prevCount >= 2 && recentKm > 0 && prevKm > 0) {
    const recentPace = recentSec / recentKm;
    const prevPace = prevSec / prevKm;
    const deltaSec = Math.round(prevPace - recentPace);
    if (deltaSec >= 4) {
      items.push({
        id: 'ai-insight-pace-evolution',
        type: 'ai_coaching_tip',
        createdAt: todayIso,
        user: { id: 'ai-coach', name: 'Treinador IA' },
        data: {
          aiCategory: 'evolution',
          aiTitle: 'Evolução de Pace nas últimas 3 semanas',
          aiMessage: `Parabéns${athleteName ? `, ${athleteName.split(' ')[0]}` : ''}! Seu pace médio baixou ${deltaSec}s/km em relação às 3 semanas anteriores (${formatFeedPace(prevPace)} → ${formatFeedPace(recentPace)}/km).`,
        },
      });
    } else if (deltaSec <= -8) {
      items.push({
        id: 'ai-insight-pace-load',
        type: 'ai_coaching_tip',
        createdAt: todayIso,
        user: { id: 'ai-coach', name: 'Treinador IA' },
        data: {
          aiCategory: 'consistency',
          aiTitle: 'Volume e Recuperação',
          aiMessage: `Seu ritmo médio subiu ${Math.abs(deltaSec)}s/km nas últimas 3 semanas (${formatFeedPace(recentPace)}/km). Se aumentou o volume ou incluiu mais altimetria, priorize descanso e sono de qualidade.`,
        },
      });
    }
  }

  // 2. Monthly goal highlight
  if (monthKm > 0 && monthlyGoal > 0) {
    const monthName = monthsPt[now.getMonth()];
    const pct = Math.round((monthKm / monthlyGoal) * 100);
    if (monthKm >= monthlyGoal) {
      items.push({
        id: `ai-insight-month-goal-${now.getFullYear()}-${now.getMonth()}`,
        type: 'ai_coaching_tip',
        createdAt: todayIso,
        user: { id: 'ai-coach', name: 'Treinador IA' },
        data: {
          aiCategory: 'goal',
          aiTitle: `Meta de ${monthName} superada!`,
          aiMessage: `Você já acumulou ${formatFeedDistance(monthKm)} km em ${monthName}${monthElevation > 0 ? ` com +${monthElevation} m de altimetria` : ''}, batendo ${pct}% da sua meta de ${monthlyGoal} km.`,
        },
      });
    } else {
      const remaining = Math.max(0, monthlyGoal - monthKm);
      items.push({
        id: `ai-insight-month-progress-${now.getFullYear()}-${now.getMonth()}`,
        type: 'ai_coaching_tip',
        createdAt: todayIso,
        user: { id: 'ai-coach', name: 'Treinador IA' },
        data: {
          aiCategory: 'goal',
          aiTitle: `Progresso de ${monthName}: ${pct}%`,
          aiMessage: `Você já rodou ${formatFeedDistance(monthKm)} km neste mês. Faltam ${formatFeedDistance(remaining)} km para atingir sua meta mensal de ${monthlyGoal} km.`,
        },
      });
    }
  }

  // 3. Weekly consistency check
  if (weekKm > 0 && weeklyGoal > 0) {
    const pctWeek = Math.round((weekKm / weeklyGoal) * 100);
    items.push({
      id: 'ai-insight-weekly-volume',
      type: 'ai_coaching_tip',
      createdAt: todayIso,
      user: { id: 'ai-coach', name: 'Treinador IA' },
      data: {
        aiCategory: 'consistency',
        aiTitle: pctWeek >= 100 ? 'Meta semanal concluída!' : 'Ritmo da sua semana',
        aiMessage:
          pctWeek >= 100
            ? `Excelente constância! Você somou ${formatFeedDistance(weekKm)} km nesta semana e superou a meta de ${weeklyGoal} km.`
            : `Esta semana está em ${formatFeedDistance(weekKm)} km (${pctWeek}% da meta de ${weeklyGoal} km). Continue firme nos treinos planejados!`,
      },
    });
  }

  // 4. Micro-learning tips tailored to profile level
  const tips = buildCoachingTipsByLevel(userProfile.level);
  tips.forEach(tip => {
    items.push({
      id: `ai-tip-${tip.id}`,
      type: 'ai_coaching_tip',
      createdAt: todayIso,
      user: { id: 'ai-coach', name: 'Treinador IA', avatarUrl: athleteAvatarUrl ? undefined : undefined },
      data: {
        aiCategory: 'tip',
        aiTitle: tip.title,
        aiMessage: tip.message,
      },
    });
  });

  return items;
}

export interface BuildHybridFeedArgs {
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
  communityPosts: CommunityPostRecord[];
  interactions: FeedInteractionsMap;
}

export function buildHybridFeedItems(args: BuildHybridFeedArgs): FeedItem[] {
  const {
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
  } = args;

  const displayName = athleteName.trim() || 'Você (Atleta)';

  const hydrate = (
    raw: Omit<FeedItem, 'reactions' | 'comments' | 'commentsCount'>
  ): FeedItem => {
    const saved = interactions[raw.id];
    const reactions: FeedItemReactions = saved?.reactions
      ? {
          fire: Number(saved.reactions.fire) || 0,
          lightning: Number(saved.reactions.lightning) || 0,
          muscle: Number(saved.reactions.muscle) || 0,
          run: Number(saved.reactions.run) || 0,
          userReactedWith: saved.reactions.userReactedWith,
        }
      : emptyReactions();
    const comments = Array.isArray(saved?.comments) ? saved.comments : [];
    return {
      ...raw,
      reactions,
      comments,
      commentsCount: comments.length,
    };
  };

  // User-created community posts
  const postItems: FeedItem[] = communityPosts.map(post =>
    hydrate({
      id: `post-${post.id}`,
      type: 'community_post',
      createdAt: post.createdAt,
      user: { id: 'me', name: displayName, avatarUrl: athleteAvatarUrl || undefined },
      data: {
        postText: post.text,
        postTag: post.tag,
        photoUrl: post.photoDataUrl,
      },
    })
  );

  // Real run activities sorted newest first
  const sortedRuns = [...runs].sort((a, b) => {
    const cmp = b.date.localeCompare(a.date);
    if (cmp !== 0) return cmp;
    return (b.startTime || '').localeCompare(a.startTime || '');
  });

  const runItems: FeedItem[] = sortedRuns.map(run => {
    const runPhotos = photosByRun[run.id] || [];
    const primaryPhoto = runPhotos[0]?.dataUrl;
    const createdAt =
      run.startTime && /^\d{2}:\d{2}$/.test(run.startTime)
        ? `${run.date}T${run.startTime}:00`
        : run.date;

    return hydrate({
      id: `run-${run.id}`,
      type: 'run_activity',
      createdAt,
      user: { id: 'me', name: displayName, avatarUrl: athleteAvatarUrl || undefined },
      data: {
        runId: run.id,
        run,
        workoutType: run.type,
        distance: run.distance,
        paceFormatted: formatFeedPace(run.paceSeconds),
        timeFormatted: formatFeedTime(run.timeSeconds),
        elevationGain: run.elevationGain,
        photoUrl: primaryPhoto,
        photoCount: runPhotos.length,
        photos: runPhotos,
        summaryPolyline: run.summaryPolyline,
        notes: run.notes,
        source: run.source,
      },
    });
  });

  // Real unlocked badges
  const badgeItems: FeedItem[] = BADGE_DEFINITIONS.filter(
    b => Boolean(unlockedBadges[b.id]) || b.check(runs)
  )
    .map(b =>
      hydrate({
        id: `badge-${b.id}`,
        type: 'badge_unlocked',
        createdAt: unlockedBadges[b.id] || runs[0]?.date || new Date().toISOString().slice(0, 10),
        user: { id: 'me', name: displayName, avatarUrl: athleteAvatarUrl || undefined },
        data: {
          badgeId: b.id,
          badgeTitle: b.title,
          badgeDescription: b.description,
        },
      })
    )
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  // Real AI insights & coaching pills
  const insightItems: FeedItem[] = buildAiInsightItems({
    runs,
    userProfile,
    monthlyGoal,
    weeklyGoal,
    monthKm,
    weekKm,
    monthElevation,
    athleteName: displayName,
    athleteAvatarUrl,
  }).map(hydrate);

  // Combine chronologically with posts at top, interleaved AI insights & badges
  const coreStream: FeedItem[] = [];
  const remainingPosts = [...postItems].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const remainingRuns = [...runItems];
  const remainingInsights = [...insightItems];
  const remainingBadges = [...badgeItems];

  // Lead with user's newest post (if any) and top AI insight
  if (remainingPosts.length > 0) {
    coreStream.push(remainingPosts.shift()!);
  }
  if (remainingInsights.length > 0) {
    coreStream.push(remainingInsights.shift()!);
  }

  let cursor = 0;
  while (
    remainingPosts.length > 0 ||
    remainingRuns.length > 0 ||
    remainingInsights.length > 0 ||
    remainingBadges.length > 0
  ) {
    // Push any remaining community posts early
    if (cursor % 3 === 1 && remainingPosts.length > 0) {
      coreStream.push(remainingPosts.shift()!);
    }
    if (remainingRuns.length > 0) {
      coreStream.push(remainingRuns.shift()!);
    } else if (remainingPosts.length > 0) {
      coreStream.push(remainingPosts.shift()!);
    }

    // Interleave an AI insight every 3 runs
    if ((cursor + 1) % 3 === 0 && remainingInsights.length > 0) {
      coreStream.push(remainingInsights.shift()!);
    }
    // Interleave an unlocked badge every 4 runs (or right after runs end)
    if ((cursor + 2) % 4 === 0 && remainingBadges.length > 0) {
      coreStream.push(remainingBadges.shift()!);
    }

    if (remainingRuns.length === 0 && remainingPosts.length === 0) {
      if (remainingInsights.length > 0) coreStream.push(remainingInsights.shift()!);
      if (remainingBadges.length > 0) coreStream.push(remainingBadges.shift()!);
    }
    cursor++;
  }

  // Insert native sponsor cards naturally every 4 items (never duplicating the developer slot)
  const activeSponsors = SPONSORS.filter(s => s.active && s.id !== 'slot-parceiro-esporte');
  if (activeSponsors.length === 0 || coreStream.length === 0) return coreStream;

  const finalFeed: FeedItem[] = [];
  let sponsorIdx = 0;
  coreStream.forEach((item, idx) => {
    finalFeed.push(item);
    const shouldInsertSponsor = (idx + 1) % 4 === 0 && idx < coreStream.length - 1;
    if (shouldInsertSponsor) {
      const sponsor = activeSponsors[sponsorIdx % activeSponsors.length];
      sponsorIdx++;
      finalFeed.push({
        id: `sponsor-${sponsor.id}-${sponsorIdx}`,
        type: 'sponsor_card',
        createdAt: item.createdAt,
        user: { id: sponsor.id, name: sponsor.name },
        data: {
          sponsorId: sponsor.id,
          sponsor,
        },
        reactions: emptyReactions(),
        comments: [],
        commentsCount: 0,
      });
    }
  });

  return finalFeed;
}
