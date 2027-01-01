/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import crypto from 'node:crypto';
import type { Express, Request, Response } from 'express';
import { dbQuery, isDbConfigured } from './db.ts';
import { isAllowedRequestOrigin } from './oauthHelpers.ts';
import {
  requireSessionUser,
  resolveSessionUser,
  type SessionAuthRequest,
} from './sessionAuth.ts';

const SAFE_USER_ID_RE = /^[a-zA-Z0-9_.:-]{2,128}$/;

const PUBLIC_NAME_EXPR = `COALESCE(
  NULLIF(TRIM(u.name), ''),
  NULLIF(
    TRIM(
      split_part(TRIM(COALESCE(u.full_name, '')), ' ', 1) ||
      CASE
        WHEN split_part(TRIM(COALESCE(u.full_name, '')), ' ', 2) <> ''
        THEN ' ' || split_part(TRIM(COALESCE(u.full_name, '')), ' ', 2)
        ELSE ''
      END
    ),
    ''
  )
)`;

let legacyFriendshipsMigrated = false;

async function ensureLegacyFriendshipsMigrated(): Promise<void> {
  if (legacyFriendshipsMigrated || !isDbConfigured()) return;
  try {
    await dbQuery(
      `INSERT INTO user_friends (user_id, friend_user_id, created_at)
       SELECT user_id, friend_id, created_at
       FROM user_friendships
       ON CONFLICT (user_id, friend_user_id) DO NOTHING`
    );
    legacyFriendshipsMigrated = true;
  } catch {
    // Legacy table may not exist in fresh databases; safe to mark done
    legacyFriendshipsMigrated = true;
  }
}

function isTrustedSocialMutation(req: Request): boolean {
  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    return true;
  }
  if (req.headers['x-requested-with'] === 'XMLHttpRequest') {
    return true;
  }
  return isAllowedRequestOrigin(req.headers.origin, req);
}

async function queryUserFriendsList(userId: string): Promise<{
  friendIds: string[];
  friends: Array<{
    id: string;
    name: string;
    avatarUrl?: string;
    runsCount: number;
    isFriend: boolean;
    since: string;
  }>;
}> {
  await ensureLegacyFriendshipsMigrated();

  const rows = await dbQuery<{
    id: string;
    display_name: string | null;
    profile_picture: string | null;
    created_at: string;
    runs_count: number;
  }>(
    `SELECT
       u.id,
       ${PUBLIC_NAME_EXPR} AS display_name,
       u.profile_picture,
       uf.created_at,
       (
         (SELECT COUNT(*) FROM cloud_runs cr WHERE cr.user_id = u.id) +
         (SELECT COUNT(*) FROM runs sr WHERE sr.user_id = u.id)
       )::int AS runs_count
     FROM user_friends uf
     INNER JOIN users u ON u.id = uf.friend_user_id
     WHERE uf.user_id = $1
     ORDER BY uf.created_at DESC`,
    [userId]
  );

  return {
    friendIds: rows.rows.map((r) => r.id),
    friends: rows.rows.map((r) => ({
      id: r.id,
      name: getPublicDisplayName(r.display_name),
      avatarUrl: r.profile_picture || undefined,
      runsCount: Number(r.runs_count) || 0,
      isFriend: true,
      since: r.created_at,
    })),
  };
}

export interface RealtimeSocialNotification {
  id: string;
  recipientUserId: string;
  actorUserId: string;
  actorName: string;
  actorAvatarUrl: string | null;
  type: 'friend_added' | 'feed_viewed';
  readAt: string | null;
  createdAt: string;
}

// Active SSE streams keyed by internal users.id
const notificationStreams = new Map<string, Set<Response>>();

function broadcastSocialNotification(
  recipientUserId: string,
  payload: RealtimeSocialNotification
): void {
  const listeners = notificationStreams.get(recipientUserId);
  if (!listeners || listeners.size === 0) return;

  const frame = `event: notification\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const res of listeners) {
    try {
      res.write(frame);
    } catch {
      listeners.delete(res);
    }
  }
}

function getPublicDisplayName(name: string | null | undefined): string {
  const trimmed = (name || '').trim();
  return trimmed ? trimmed.slice(0, 40) : 'Atleta';
}

function normalizeSearchTerm(raw: string): string {
  return raw
    .trim()
    .slice(0, 60)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

async function recordViewAndNotify(params: {
  targetUserId: string;
  viewerUserId: string;
  viewerName: string;
  viewerAvatarUrl: string | null;
}): Promise<boolean> {
  const { targetUserId, viewerUserId, viewerName, viewerAvatarUrl } = params;
  if (targetUserId === viewerUserId) return false;

  const targetExists = await dbQuery<{ id: string }>(
    'SELECT id FROM users WHERE id = $1 LIMIT 1',
    [targetUserId]
  );
  if (targetExists.rows.length === 0) return false;

  const recentView = await dbQuery<{ id: string }>(
    `SELECT id FROM feed_views
     WHERE target_user_id = $1
       AND viewer_user_id = $2
       AND viewed_at > NOW() - INTERVAL '10 minutes'
     ORDER BY viewed_at DESC
     LIMIT 1`,
    [targetUserId, viewerUserId]
  );

  if (recentView.rows.length > 0) {
    await dbQuery('UPDATE feed_views SET viewed_at = NOW() WHERE id = $1', [recentView.rows[0].id]);
    return false;
  }

  const viewId = crypto.randomUUID();
  await dbQuery(
    `INSERT INTO feed_views (id, target_user_id, viewer_user_id, viewed_at)
     VALUES ($1, $2, $3, NOW())`,
    [viewId, targetUserId, viewerUserId]
  );

  const notifId = crypto.randomUUID();
  const inserted = await dbQuery<{ created_at: string }>(
    `INSERT INTO social_notifications (id, recipient_user_id, actor_user_id, actor_name, actor_avatar_url, type)
     VALUES ($1, $2, $3, $4, $5, 'feed_viewed')
     RETURNING created_at`,
    [notifId, targetUserId, viewerUserId, viewerName, viewerAvatarUrl]
  );

  broadcastSocialNotification(targetUserId, {
    id: notifId,
    recipientUserId: targetUserId,
    actorUserId: viewerUserId,
    actorName: viewerName,
    actorAvatarUrl: viewerAvatarUrl,
    type: 'feed_viewed',
    readAt: null,
    createdAt: inserted.rows[0]?.created_at || new Date().toISOString(),
  });

  return true;
}

export function registerSocialRoutes(app: Express): void {
  // GET /api/social/users?q=... - Accent-insensitive tokenized search & full directory of registered athletes (public display name ONLY, zero PII)
  app.get('/api/social/users', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!isDbConfigured()) {
      return res.json({
        currentUserId: null,
        authenticated: false,
        totalCount: 0,
        users: [],
        offline: true,
      });
    }

    try {
      const caller = await resolveSessionUser(req);
      const rawQuery = typeof req.query['q'] === 'string' ? req.query['q'].trim() : '';
      const includeSelfOnEmpty = req.query['includeSelf'] === '1';
      const tokens = rawQuery
        .split(/\s+/)
        .map((t) => normalizeSearchTerm(t))
        .filter(Boolean)
        .slice(0, 5);

      const publicNameExpr = PUBLIC_NAME_EXPR;

      const normalizedNameExpr = `translate(
        lower(${publicNameExpr}),
        'áàãâäéèêëíìîïóòõôöúùûüçñ',
        'aaaaaeeeeiiiiooooouuuucn'
      )`;

      const params: unknown[] = [];
      const conditions: string[] = [`${publicNameExpr} IS NOT NULL`];

      if (tokens.length > 0) {
        for (const token of tokens) {
          params.push(`%${token}%`);
          conditions.push(`${normalizedNameExpr} LIKE $${params.length} ESCAPE '\\'`);
        }
      } else if (caller?.id && !includeSelfOnEmpty) {
        params.push(caller.id);
        conditions.push(`u.id <> $${params.length}`);
      }

      const orderClause =
        tokens.length > 0
          ? 'ORDER BY runs_count DESC, display_name ASC'
          : 'ORDER BY runs_count DESC, u.created_at DESC, display_name ASC';

      const rows = await dbQuery<{
        id: string;
        display_name: string;
        profile_picture: string | null;
        runs_count: number;
      }>(
        `SELECT
           u.id,
           ${publicNameExpr} AS display_name,
           u.profile_picture,
           (
             (SELECT COUNT(*) FROM cloud_runs cr WHERE cr.user_id = u.id) +
             (SELECT COUNT(*) FROM runs sr WHERE sr.user_id = u.id)
           )::int AS runs_count
         FROM users u
         WHERE ${conditions.join(' AND ')}
         ${orderClause}
         LIMIT 100`,
        params
      );

      let friendSet = new Set<string>();
      if (caller) {
        await ensureLegacyFriendshipsMigrated();
        const friendRows = await dbQuery<{ friend_user_id: string }>(
          'SELECT friend_user_id FROM user_friends WHERE user_id = $1',
          [caller.id]
        );
        friendSet = new Set(friendRows.rows.map((r) => r.friend_user_id));
      }

      return res.json({
        currentUserId: caller?.id ?? null,
        authenticated: Boolean(caller),
        totalCount: rows.rows.length,
        users: rows.rows.map((row) => ({
          id: row.id,
          name: getPublicDisplayName(row.display_name),
          avatarUrl: row.profile_picture || undefined,
          runsCount: Number(row.runs_count) || 0,
          isFriend: friendSet.has(row.id),
          isSelf: Boolean(caller && row.id === caller.id),
        })),
      });
    } catch {
      return res.status(500).json({ error: 'Não foi possível buscar atletas.' });
    }
  });

  // GET /api/social/friends - List authenticated user's persisted friends from PostgreSQL (Google, Direct App, or Strava session)
  app.get('/api/social/friends', requireSessionUser, async (req: SessionAuthRequest, res: Response) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    if (!isDbConfigured()) {
      return res.json({ currentUserId: null, friendIds: [], friends: [] });
    }

    try {
      const currentUser = req.sessionUser;
      if (!currentUser) {
        return res.status(401).json({ error: 'Não autenticado.' });
      }

      const { friendIds, friends } = await queryUserFriendsList(currentUser.id);
      return res.json({
        currentUserId: currentUser.id,
        friendIds,
        friends,
      });
    } catch {
      return res.status(500).json({ error: 'Não foi possível carregar sua lista de amigos.' });
    }
  });

  // POST /api/social/friends/toggle - Add or remove a friend in PostgreSQL user_friends + real-time notification
  app.post('/api/social/friends/toggle', requireSessionUser, async (req: SessionAuthRequest, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!isDbConfigured()) {
      return res.status(503).json({ error: 'Banco de dados indisponível.' });
    }

    if (!isTrustedSocialMutation(req)) {
      return res.status(403).json({ error: 'Origem da requisição não autorizada.' });
    }

    try {
      const currentUser = req.sessionUser;
      if (!currentUser) {
        return res.status(401).json({ error: 'Não autenticado.' });
      }

      const body = (req.body || {}) as Record<string, unknown>;
      const targetUserId =
        typeof body['targetUserId'] === 'string' && body['targetUserId'].trim()
          ? body['targetUserId'].trim()
          : typeof body['friendId'] === 'string'
            ? body['friendId'].trim()
            : '';
      if (!SAFE_USER_ID_RE.test(targetUserId) || targetUserId === currentUser.id) {
        return res.status(400).json({ error: 'Atleta inválido para amizade.' });
      }

      const targetCheck = await dbQuery<{ id: string }>(
        'SELECT id FROM users WHERE id = $1 LIMIT 1',
        [targetUserId]
      );
      if (targetCheck.rows.length === 0) {
        return res.status(404).json({ error: 'Atleta não encontrado.' });
      }

      await ensureLegacyFriendshipsMigrated();

      const existing = await dbQuery<{ friend_user_id: string }>(
        'SELECT friend_user_id FROM user_friends WHERE user_id = $1 AND friend_user_id = $2 LIMIT 1',
        [currentUser.id, targetUserId]
      );

      let isNowFriend = false;
      if (existing.rows.length > 0) {
        await dbQuery(
          'DELETE FROM user_friends WHERE user_id = $1 AND friend_user_id = $2',
          [currentUser.id, targetUserId]
        );
        // Keep legacy table clean if it exists
        await dbQuery(
          'DELETE FROM user_friendships WHERE user_id = $1 AND friend_id = $2',
          [currentUser.id, targetUserId]
        ).catch(() => {});
        isNowFriend = false;
      } else {
        await dbQuery(
          `INSERT INTO user_friends (user_id, friend_user_id)
           VALUES ($1, $2)
           ON CONFLICT (user_id, friend_user_id) DO NOTHING`,
          [currentUser.id, targetUserId]
        );
        isNowFriend = true;

        const actorName = getPublicDisplayName(currentUser.name);
        const actorAvatarUrl = currentUser.profilePicture ?? null;
        const notifId = crypto.randomUUID();
        const inserted = await dbQuery<{ created_at: string }>(
          `INSERT INTO social_notifications (id, recipient_user_id, actor_user_id, actor_name, actor_avatar_url, type)
           VALUES ($1, $2, $3, $4, $5, 'friend_added')
           RETURNING created_at`,
          [notifId, targetUserId, currentUser.id, actorName, actorAvatarUrl]
        );

        broadcastSocialNotification(targetUserId, {
          id: notifId,
          recipientUserId: targetUserId,
          actorUserId: currentUser.id,
          actorName,
          actorAvatarUrl,
          type: 'friend_added',
          readAt: null,
          createdAt: inserted.rows[0]?.created_at || new Date().toISOString(),
        });
      }

      const { friendIds, friends } = await queryUserFriendsList(currentUser.id);

      return res.json({
        success: true,
        isFriend: isNowFriend,
        friendIds,
        friends,
      });
    } catch {
      return res.status(500).json({ error: 'Não foi possível atualizar a amizade.' });
    }
  });

  // GET /api/social/user/:userId/feed - View another athlete's public runs (both cloud_runs & Strava runs) + record view
  app.get('/api/social/user/:userId/feed', async (req: Request, res: Response) => {
    if (!isDbConfigured()) {
      return res.status(503).json({ error: 'Banco de dados indisponível.' });
    }

    const targetUserId = typeof req.params['userId'] === 'string' ? req.params['userId'].trim() : '';
    if (!SAFE_USER_ID_RE.test(targetUserId)) {
      return res.status(400).json({ error: 'Identificador de atleta inválido.' });
    }

    try {
      const targetResult = await dbQuery<{
        id: string;
        name: string | null;
        profile_picture: string | null;
      }>(
        'SELECT id, name, profile_picture FROM users WHERE id = $1 LIMIT 1',
        [targetUserId]
      );

      const target = targetResult.rows[0];
      if (!target) {
        return res.status(404).json({ error: 'Atleta não encontrado.' });
      }

      const caller = await resolveSessionUser(req);
      const isOwn = Boolean(caller && caller.id === target.id);
      let isFriend = false;

      if (caller && !isOwn) {
        await ensureLegacyFriendshipsMigrated();
        const friendCheck = await dbQuery<{ friend_user_id: string }>(
          'SELECT friend_user_id FROM user_friends WHERE user_id = $1 AND friend_user_id = $2 LIMIT 1',
          [caller.id, target.id]
        );
        isFriend = friendCheck.rows.length > 0;

        await recordViewAndNotify({
          targetUserId: target.id,
          viewerUserId: caller.id,
          viewerName: getPublicDisplayName(caller.name),
          viewerAvatarUrl: caller.profilePicture ?? null,
        });
      }

      const [cloudRunsResult, stravaRunsResult] = await Promise.all([
        dbQuery<{
          id: string;
          date: string;
          start_time: string | null;
          distance: number;
          time_seconds: number;
          pace_seconds: number;
          type: string;
          notes: string | null;
          elevation_gain: number | null;
          summary_polyline: string | null;
          strava_activity_id: string | null;
          source: string | null;
        }>(
          `SELECT id, date, start_time, distance, time_seconds, pace_seconds, type, notes, elevation_gain, summary_polyline, strava_activity_id, source
           FROM cloud_runs
           WHERE user_id = $1
           ORDER BY date DESC, start_time DESC NULLS LAST
           LIMIT 30`,
          [target.id]
        ),
        dbQuery<{
          id: string;
          strava_activity_id: string;
          date: string;
          start_time: string | null;
          distance_km: number;
          time_seconds: number;
          pace_seconds: number;
          type: string;
          notes: string | null;
          elevation_gain: number | null;
          summary_polyline: string | null;
          source: string | null;
        }>(
          `SELECT id, strava_activity_id::text, date, start_time, distance_km, time_seconds, pace_seconds, type, notes, elevation_gain, summary_polyline, source
           FROM runs
           WHERE user_id = $1
           ORDER BY date DESC, start_time DESC NULLS LAST
           LIMIT 30`,
          [target.id]
        ),
      ]);

      const seenStravaIds = new Set<string>();
      const seenRunIds = new Set<string>();
      const combinedRuns: Array<{
        id: string;
        date: string;
        startTime?: string;
        distance: number;
        timeSeconds: number;
        paceSeconds: number;
        type: string;
        notes?: string;
        elevationGain?: number;
        summaryPolyline?: string;
        source?: string;
      }> = [];

      for (const r of cloudRunsResult.rows) {
        seenRunIds.add(r.id);
        if (r.strava_activity_id) seenStravaIds.add(r.strava_activity_id);
        combinedRuns.push({
          id: r.id,
          date: r.date,
          startTime: r.start_time || undefined,
          distance: Number(r.distance) || 0,
          timeSeconds: Number(r.time_seconds) || 0,
          paceSeconds: Number(r.pace_seconds) || 0,
          type: r.type,
          notes: r.notes || undefined,
          elevationGain: typeof r.elevation_gain === 'number' ? r.elevation_gain : undefined,
          summaryPolyline: r.summary_polyline || undefined,
          source: r.source || undefined,
        });
      }

      for (const r of stravaRunsResult.rows) {
        if (seenRunIds.has(r.id) || (r.strava_activity_id && seenStravaIds.has(r.strava_activity_id))) {
          continue;
        }
        seenRunIds.add(r.id);
        combinedRuns.push({
          id: r.id,
          date: r.date,
          startTime: r.start_time || undefined,
          distance: Number(r.distance_km) || 0,
          timeSeconds: Number(r.time_seconds) || 0,
          paceSeconds: Number(r.pace_seconds) || 0,
          type: r.type,
          notes: r.notes || undefined,
          elevationGain: typeof r.elevation_gain === 'number' ? r.elevation_gain : undefined,
          summaryPolyline: r.summary_polyline || undefined,
          source: r.source || 'strava_api',
        });
      }

      combinedRuns.sort((a, b) => {
        const d = b.date.localeCompare(a.date);
        if (d !== 0) return d;
        return (b.startTime || '').localeCompare(a.startTime || '');
      });

      return res.json({
        athlete: {
          id: target.id,
          name: getPublicDisplayName(target.name),
          avatarUrl: target.profile_picture || undefined,
        },
        isOwn,
        isFriend,
        runs: combinedRuns.slice(0, 30),
      });
    } catch {
      return res.status(500).json({ error: 'Não foi possível carregar o feed deste atleta.' });
    }
  });

  // GET /api/social/views - List recent athletes who viewed current user's feed
  app.get('/api/social/views', requireSessionUser, async (req: SessionAuthRequest, res: Response) => {
    if (!isDbConfigured()) {
      return res.json({ views: [] });
    }

    try {
      const currentUser = req.sessionUser;
      if (!currentUser) {
        return res.status(401).json({ error: 'Não autenticado.' });
      }

      const rows = await dbQuery<{
        viewer_user_id: string;
        viewer_name: string | null;
        viewer_avatar_url: string | null;
        viewed_at: string;
      }>(
        `SELECT fv.viewer_user_id, u.name AS viewer_name, u.profile_picture AS viewer_avatar_url, fv.viewed_at
         FROM feed_views fv
         INNER JOIN users u ON u.id = fv.viewer_user_id
         WHERE fv.target_user_id = $1
         ORDER BY fv.viewed_at DESC
         LIMIT 50`,
        [currentUser.id]
      );

      return res.json({
        views: rows.rows.map((r) => ({
          viewerId: r.viewer_user_id,
          viewerName: getPublicDisplayName(r.viewer_name),
          viewerAvatarUrl: r.viewer_avatar_url || undefined,
          viewedAt: r.viewed_at,
        })),
      });
    } catch {
      return res.status(500).json({ error: 'Não foi possível carregar as visualizações do feed.' });
    }
  });

  // POST /api/social/views - Explicitly record a feed view + real-time notification
  app.post('/api/social/views', requireSessionUser, async (req: SessionAuthRequest, res: Response) => {
    if (!isDbConfigured()) {
      return res.status(503).json({ error: 'Banco de dados indisponível.' });
    }

    try {
      const currentUser = req.sessionUser;
      if (!currentUser) {
        return res.status(401).json({ error: 'Não autenticado.' });
      }

      const body = (req.body || {}) as Record<string, unknown>;
      const targetUserId = typeof body['targetUserId'] === 'string' ? body['targetUserId'].trim() : '';
      if (!SAFE_USER_ID_RE.test(targetUserId) || targetUserId === currentUser.id) {
        return res.status(400).json({ error: 'Destinatário inválido.' });
      }

      const recorded = await recordViewAndNotify({
        targetUserId,
        viewerUserId: currentUser.id,
        viewerName: getPublicDisplayName(currentUser.name),
        viewerAvatarUrl: currentUser.profilePicture ?? null,
      });

      return res.json({ success: true, recorded });
    } catch {
      return res.status(500).json({ error: 'Não foi possível registrar a visualização.' });
    }
  });

  // GET /api/social/notifications - List recent social notifications and unread count
  app.get('/api/social/notifications', requireSessionUser, async (req: SessionAuthRequest, res: Response) => {
    if (!isDbConfigured()) {
      return res.json({ notifications: [], unreadCount: 0 });
    }

    try {
      const currentUser = req.sessionUser;
      if (!currentUser) {
        return res.status(401).json({ error: 'Não autenticado.' });
      }

      const rows = await dbQuery<{
        id: string;
        recipient_user_id: string;
        actor_user_id: string;
        actor_name: string;
        actor_avatar_url: string | null;
        type: 'friend_added' | 'feed_viewed';
        read_at: string | null;
        created_at: string;
      }>(
        `SELECT id, recipient_user_id, actor_user_id, actor_name, actor_avatar_url, type, read_at, created_at
         FROM social_notifications
         WHERE recipient_user_id = $1
         ORDER BY created_at DESC
         LIMIT 30`,
        [currentUser.id]
      );

      const notifications: RealtimeSocialNotification[] = rows.rows.map((r) => ({
        id: r.id,
        recipientUserId: r.recipient_user_id,
        actorUserId: r.actor_user_id,
        actorName: getPublicDisplayName(r.actor_name),
        actorAvatarUrl: r.actor_avatar_url || null,
        type: r.type,
        readAt: r.read_at,
        createdAt: r.created_at,
      }));

      const unreadCount = notifications.filter((n) => !n.readAt).length;
      res.setHeader('Cache-Control', 'no-store');
      return res.json({ notifications, unreadCount });
    } catch {
      return res.status(500).json({ error: 'Não foi possível carregar as notificações.' });
    }
  });

  // POST /api/social/notifications/read - Mark one or all notifications as read
  app.post('/api/social/notifications/read', requireSessionUser, async (req: SessionAuthRequest, res: Response) => {
    if (!isDbConfigured()) {
      return res.json({ success: true });
    }

    try {
      const currentUser = req.sessionUser;
      if (!currentUser) {
        return res.status(401).json({ error: 'Não autenticado.' });
      }

      const body = (req.body || {}) as Record<string, unknown>;
      const notificationId =
        typeof body['notificationId'] === 'string' ? body['notificationId'].trim() : '';

      if (notificationId && SAFE_USER_ID_RE.test(notificationId)) {
        await dbQuery(
          `UPDATE social_notifications
           SET read_at = COALESCE(read_at, NOW())
           WHERE id = $1 AND recipient_user_id = $2`,
          [notificationId, currentUser.id]
        );
      } else {
        await dbQuery(
          `UPDATE social_notifications
           SET read_at = NOW()
           WHERE recipient_user_id = $1 AND read_at IS NULL`,
          [currentUser.id]
        );
      }

      return res.json({ success: true });
    } catch {
      return res.status(500).json({ error: 'Não foi possível atualizar as notificações.' });
    }
  });

  // GET /api/social/notifications/stream - Authenticated real-time SSE stream (Google or Strava session)
  app.get('/api/social/notifications/stream', requireSessionUser, async (req: SessionAuthRequest, res: Response) => {
    if (!isDbConfigured()) {
      return res.status(503).json({ error: 'Banco de dados indisponível.' });
    }

    try {
      const currentUser = req.sessionUser;
      if (!currentUser) {
        return res.status(401).json({ error: 'Não autenticado.' });
      }

      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.setHeader('X-Accel-Buffering', 'no');
      res.flushHeaders?.();

      let listeners = notificationStreams.get(currentUser.id);
      if (!listeners) {
        listeners = new Set();
        notificationStreams.set(currentUser.id, listeners);
      }
      listeners.add(res);

      res.write(`event: connected\ndata: ${JSON.stringify({ userId: currentUser.id })}\n\n`);

      const heartbeat = setInterval(() => {
        try {
          res.write(': ping\n\n');
        } catch {
          clearInterval(heartbeat);
        }
      }, 25_000);

      req.on('close', () => {
        clearInterval(heartbeat);
        const set = notificationStreams.get(currentUser.id);
        if (set) {
          set.delete(res);
          if (set.size === 0) {
            notificationStreams.delete(currentUser.id);
          }
        }
      });
    } catch {
      if (!res.headersSent) {
        return res.status(500).json({ error: 'Falha ao iniciar notificações em tempo real.' });
      }
    }
  });
}
