/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { auth } from '../lib/firebase';
import type { Run } from '../App';
import { isSafeFeedImageUrl } from './feed';

export const FRIENDS_STORAGE_KEY = 'corridas_de_rua_friends_v1';
export const VIEWS_STORAGE_KEY = 'corridas_de_rua_feed_views_v1';

export interface FeedViewerRecord {
  viewerId: string;
  viewerName: string;
  viewerAvatarUrl?: string;
  viewedAt: string;
}

export interface PublicAthleteSummary {
  id: string;
  name: string;
  avatarUrl?: string;
  runsCount: number;
  isFriend: boolean;
  isSelf?: boolean;
  since?: string;
}

export interface RemoteAthleteFeed {
  athlete: {
    id: string;
    name: string;
    avatarUrl?: string;
  };
  isOwn: boolean;
  isFriend: boolean;
  runs: Run[];
}

export interface SocialNotificationRecord {
  id: string;
  recipientUserId: string;
  actorUserId: string;
  actorName: string;
  actorAvatarUrl: string | null;
  type: 'friend_added' | 'feed_viewed';
  readAt: string | null;
  createdAt: string;
}

// ---------- Local Cache Helpers (Offline Support) ----------

export function getStoredFriends(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(FRIENDS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

export function saveStoredFriends(friendIds: string[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(FRIENDS_STORAGE_KEY, JSON.stringify(Array.from(new Set(friendIds))));
  } catch {
    // Ignore storage quota errors
  }
}

export function toggleFriend(friendId: string): string[] {
  const current = getStoredFriends();
  const exists = current.includes(friendId);
  const updated = exists ? current.filter((id) => id !== friendId) : [...current, friendId];
  saveStoredFriends(updated);
  return updated;
}

export function isFriend(friendId: string): boolean {
  return getStoredFriends().includes(friendId);
}

export function recordFeedView(
  targetUserId: string,
  viewer: { id: string; name: string; avatarUrl?: string }
): void {
  if (typeof window === 'undefined' || targetUserId === viewer.id) return;
  try {
    const raw = window.localStorage.getItem(VIEWS_STORAGE_KEY);
    const views: FeedViewerRecord[] = raw ? JSON.parse(raw) : [];
    const filtered = Array.isArray(views) ? views.filter((v) => v.viewerId !== viewer.id) : [];
    filtered.unshift({
      viewerId: viewer.id,
      viewerName: viewer.name,
      viewerAvatarUrl:
        viewer.avatarUrl && isSafeFeedImageUrl(viewer.avatarUrl) ? viewer.avatarUrl : undefined,
      viewedAt: new Date().toISOString(),
    });
    window.localStorage.setItem(VIEWS_STORAGE_KEY, JSON.stringify(filtered.slice(0, 50)));
  } catch {
    // Ignore storage quota errors
  }
}

export function saveFeedViews(views: FeedViewerRecord[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(VIEWS_STORAGE_KEY, JSON.stringify(views.slice(0, 50)));
  } catch {
    // Ignore storage quota errors
  }
}

export function getFeedViews(): FeedViewerRecord[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(VIEWS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

// ---------- Cloud-Synced Social APIs (Firebase Auth + Strava Session Cookie) ----------

async function buildSessionHeaders(extra?: HeadersInit): Promise<Headers> {
  const headers = new Headers(extra);
  try {
    await auth.authStateReady();
    if (auth.currentUser) {
      const token = await auth.currentUser.getIdToken();
      headers.set('Authorization', `Bearer ${token}`);
    }
  } catch {
    // Fall back to Strava HTTP-only session cookie
  }
  return headers;
}

async function sessionSocialFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const headers = await buildSessionHeaders(init.headers);
  if (!headers.has('X-Requested-With')) {
    headers.set('X-Requested-With', 'XMLHttpRequest');
  }
  if (typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  return fetch(input, {
    ...init,
    cache: init.cache ?? 'no-store',
    headers,
    credentials: 'include',
  });
}

export async function searchPublicAthletes(
  query: string,
  options?: { includeSelf?: boolean }
): Promise<{
  ok: boolean;
  currentUserId: string | null;
  authenticated: boolean;
  totalCount: number;
  users: PublicAthleteSummary[];
}> {
  try {
    const params = new URLSearchParams();
    if (query.trim()) params.set('q', query.trim());
    if (options?.includeSelf) params.set('includeSelf', '1');
    const qs = params.toString() ? `?${params.toString()}` : '';
    const res = await sessionSocialFetch(`/api/social/users${qs}`, { cache: 'no-store' });
    if (!res.ok) {
      return { ok: false, currentUserId: null, authenticated: false, totalCount: 0, users: [] };
    }
    const data = (await res.json()) as {
      currentUserId?: string | null;
      authenticated?: boolean;
      totalCount?: number;
      users?: PublicAthleteSummary[];
    };
    const safeUsers = (data.users || []).map((u) => ({
      ...u,
      avatarUrl: u.avatarUrl && isSafeFeedImageUrl(u.avatarUrl) ? u.avatarUrl : undefined,
    }));
    return {
      ok: true,
      currentUserId: data.currentUserId ?? null,
      authenticated: Boolean(data.authenticated),
      totalCount: typeof data.totalCount === 'number' ? data.totalCount : safeUsers.length,
      users: safeUsers,
    };
  } catch {
    return { ok: false, currentUserId: null, authenticated: false, totalCount: 0, users: [] };
  }
}

export async function fetchMyFriends(): Promise<{
  ok: boolean;
  authenticated: boolean;
  currentUserId: string | null;
  friendIds: string[];
  friends: PublicAthleteSummary[];
}> {
  try {
    const res = await sessionSocialFetch('/api/social/friends', { cache: 'no-store' });
    if (res.status === 401) {
      saveStoredFriends([]);
      return {
        ok: false,
        authenticated: false,
        currentUserId: null,
        friendIds: [],
        friends: [],
      };
    }
    if (!res.ok) {
      return {
        ok: false,
        authenticated: false,
        currentUserId: null,
        friendIds: getStoredFriends(),
        friends: [],
      };
    }
    const data = (await res.json()) as {
      currentUserId?: string | null;
      friendIds?: string[];
      friends?: PublicAthleteSummary[];
    };
    const ids = Array.isArray(data.friendIds)
      ? Array.from(new Set(data.friendIds.filter((id): id is string => typeof id === 'string')))
      : [];
    saveStoredFriends(ids);
    const safeFriends = (data.friends || []).map((f) => ({
      ...f,
      isFriend: true,
      avatarUrl: f.avatarUrl && isSafeFeedImageUrl(f.avatarUrl) ? f.avatarUrl : undefined,
    }));
    return {
      ok: true,
      authenticated: Boolean(data.currentUserId),
      currentUserId: data.currentUserId ?? null,
      friendIds: ids,
      friends: safeFriends,
    };
  } catch {
    return {
      ok: false,
      authenticated: false,
      currentUserId: null,
      friendIds: getStoredFriends(),
      friends: [],
    };
  }
}

export async function toggleFriendRemote(targetUserId: string): Promise<{
  ok: boolean;
  requiresAuth?: boolean;
  isFriend: boolean;
  friendIds: string[];
  friends?: PublicAthleteSummary[];
  error?: string;
}> {
  try {
    const res = await sessionSocialFetch('/api/social/friends/toggle', {
      method: 'POST',
      cache: 'no-store',
      body: JSON.stringify({ targetUserId, friendId: targetUserId }),
    });
    if (res.status === 401) {
      const errBody = (await res.json().catch(() => ({}))) as { error?: string };
      return {
        ok: false,
        requiresAuth: true,
        isFriend: isFriend(targetUserId),
        friendIds: getStoredFriends(),
        error:
          errBody.error ||
          'Entre na sua conta (Google, Strava ou Cadastro Direto) para adicionar amigos e liberar curtidas.',
      };
    }
    if (!res.ok) {
      const errBody = (await res.json().catch(() => ({}))) as { error?: string };
      return {
        ok: false,
        isFriend: isFriend(targetUserId),
        friendIds: getStoredFriends(),
        error: errBody.error || 'Não foi possível atualizar a amizade.',
      };
    }
    const data = (await res.json()) as {
      isFriend: boolean;
      friendIds: string[];
      friends?: PublicAthleteSummary[];
    };
    const nextIds = Array.isArray(data.friendIds)
      ? Array.from(new Set(data.friendIds.filter((id): id is string => typeof id === 'string')))
      : toggleFriend(targetUserId);
    saveStoredFriends(nextIds);
    const safeFriends = Array.isArray(data.friends)
      ? data.friends.map((f) => ({
          ...f,
          isFriend: true,
          avatarUrl: f.avatarUrl && isSafeFeedImageUrl(f.avatarUrl) ? f.avatarUrl : undefined,
        }))
      : undefined;
    return {
      ok: true,
      isFriend: Boolean(data.isFriend),
      friendIds: nextIds,
      friends: safeFriends,
    };
  } catch {
    return {
      ok: false,
      isFriend: isFriend(targetUserId),
      friendIds: getStoredFriends(),
      error: 'Sem conexão com o servidor para atualizar a amizade.',
    };
  }
}

export async function fetchUserPublicFeed(userId: string): Promise<RemoteAthleteFeed | null> {
  try {
    const res = await sessionSocialFetch(`/api/social/user/${encodeURIComponent(userId)}/feed`);
    if (!res.ok) return null;
    const data = (await res.json()) as RemoteAthleteFeed;
    if (!data?.athlete?.id) return null;
    return {
      athlete: {
        id: data.athlete.id,
        name: data.athlete.name || 'Atleta',
        avatarUrl:
          data.athlete.avatarUrl && isSafeFeedImageUrl(data.athlete.avatarUrl)
            ? data.athlete.avatarUrl
            : undefined,
      },
      isOwn: Boolean(data.isOwn),
      isFriend: Boolean(data.isFriend),
      runs: Array.isArray(data.runs) ? data.runs : [],
    };
  } catch {
    return null;
  }
}

export async function fetchMyFeedViews(): Promise<FeedViewerRecord[]> {
  try {
    const res = await sessionSocialFetch('/api/social/views');
    if (!res.ok) return getFeedViews();
    const data = (await res.json()) as { views?: FeedViewerRecord[] };
    const safeViews = (data.views || []).map((v) => ({
      ...v,
      viewerAvatarUrl:
        v.viewerAvatarUrl && isSafeFeedImageUrl(v.viewerAvatarUrl) ? v.viewerAvatarUrl : undefined,
    }));
    saveFeedViews(safeViews);
    return safeViews;
  } catch {
    return getFeedViews();
  }
}

export async function recordFeedViewRemote(targetUserId: string): Promise<void> {
  try {
    await sessionSocialFetch('/api/social/views', {
      method: 'POST',
      body: JSON.stringify({ targetUserId }),
    });
  } catch {
    // Non-blocking
  }
}

export async function fetchSocialNotifications(): Promise<{
  notifications: SocialNotificationRecord[];
  unreadCount: number;
}> {
  try {
    const res = await sessionSocialFetch('/api/social/notifications');
    if (!res.ok) return { notifications: [], unreadCount: 0 };
    const data = (await res.json()) as {
      notifications?: SocialNotificationRecord[];
      unreadCount?: number;
    };
    const safeNotifs = (data.notifications || []).map((n) => ({
      ...n,
      actorAvatarUrl:
        n.actorAvatarUrl && isSafeFeedImageUrl(n.actorAvatarUrl) ? n.actorAvatarUrl : null,
    }));
    return {
      notifications: safeNotifs,
      unreadCount:
        typeof data.unreadCount === 'number'
          ? data.unreadCount
          : safeNotifs.filter((n) => !n.readAt).length,
    };
  } catch {
    return { notifications: [], unreadCount: 0 };
  }
}

export async function markSocialNotificationsRead(notificationId?: string): Promise<void> {
  try {
    await sessionSocialFetch('/api/social/notifications/read', {
      method: 'POST',
      body: JSON.stringify(notificationId ? { notificationId } : {}),
    });
  } catch {
    // Non-blocking
  }
}

/**
 * Opens an authenticated Server-Sent Events (SSE) stream using streaming fetch
 * (supports both Firebase Bearer token and Strava HTTP-only session cookie).
 * Stops cleanly on HTTP 401 and auto-reconnects on transient network drops.
 */
export function subscribeSocialNotifications(handlers: {
  onNotification: (notification: SocialNotificationRecord) => void;
  onReconnect?: () => void;
}): () => void {
  let stopped = false;
  let controller: AbortController | null = null;
  let reconnectTimer: number | null = null;
  let retryDelayMs = 2000;
  let hasConnectedOnce = false;

  const scheduleReconnect = () => {
    if (stopped) return;
    if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
    reconnectTimer = window.setTimeout(() => {
      retryDelayMs = Math.min(30_000, retryDelayMs * 1.6);
      void connect();
    }, retryDelayMs);
  };

  const connect = async () => {
    if (stopped) return;
    try {
      const headers = await buildSessionHeaders({ Accept: 'text/event-stream' });
      if (stopped) return;

      controller = new AbortController();
      const res = await fetch('/api/social/notifications/stream', {
        method: 'GET',
        headers,
        credentials: 'include',
        signal: controller.signal,
      });

      if (res.status === 401) {
        // Not signed in via Google or Strava; stop silently until auth changes
        return;
      }
      if (!res.ok || !res.body) {
        scheduleReconnect();
        return;
      }

      retryDelayMs = 2000;
      if (hasConnectedOnce) {
        handlers.onReconnect?.();
      }
      hasConnectedOnce = true;

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (!stopped) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const frames = buffer.split('\n\n');
        buffer = frames.pop() || '';

        for (const frame of frames) {
          const lines = frame.split('\n');
          let eventName = 'message';
          const dataLines: string[] = [];
          for (const line of lines) {
            if (line.startsWith('event:')) {
              eventName = line.slice(6).trim();
            } else if (line.startsWith('data:')) {
              dataLines.push(line.slice(5).trim());
            }
          }
          if (eventName === 'notification' && dataLines.length > 0) {
            try {
              const parsed = JSON.parse(dataLines.join('\n')) as SocialNotificationRecord;
              if (parsed?.id && parsed?.type) {
                handlers.onNotification({
                  ...parsed,
                  actorAvatarUrl:
                    parsed.actorAvatarUrl && isSafeFeedImageUrl(parsed.actorAvatarUrl)
                      ? parsed.actorAvatarUrl
                      : null,
                });
              }
            } catch {
              // Ignore malformed SSE event payload
            }
          }
        }
      }

      if (!stopped) {
        scheduleReconnect();
      }
    } catch (err: any) {
      if (stopped || err?.name === 'AbortError') return;
      scheduleReconnect();
    }
  };

  void connect();

  return () => {
    stopped = true;
    if (reconnectTimer !== null) {
      window.clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    if (controller) {
      controller.abort();
      controller = null;
    }
  };
}
