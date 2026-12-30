/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { Express, Request, Response } from 'express';
import { dbQuery, isDbConfigured } from './db.ts';
import { adminAuth } from '../src/lib/firebase-admin.ts';

const ALLOWED_REACTIONS = new Set(['fire', 'lightning', 'muscle', 'run']);
const SAFE_ID_RE = /^[a-zA-Z0-9_.:-]{1,200}$/;
const SAFE_ACTOR_ID_RE = /^[a-zA-Z0-9_.:-]{4,128}$/;
const MAX_AVATAR_URL_LEN = 150_000;

function sanitizeAvatarUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_AVATAR_URL_LEN) return null;
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
    return trimmed;
  }
  if (/^https?:\/\/[^\s<>'"]+$/i.test(trimmed) && trimmed.length <= 2048) {
    return trimmed;
  }
  if (trimmed.startsWith('/') && !trimmed.startsWith('//') && trimmed.length <= 512) {
    return trimmed;
  }
  return null;
}

/**
 * Resolves the authoritative actor ID for a feed request:
 * - Prefers a server-verified Firebase ID token (`fb:<uid>`) when Authorization: Bearer is provided.
 * - Falls back to a validated client installation/user identifier when browsing without Firebase sign-in.
 */
async function resolveActorId(req: Request, fallbackClientId?: unknown): Promise<string | null> {
  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token) {
      try {
        const decoded = await adminAuth.verifyIdToken(token);
        if (decoded?.uid) {
          return `fb:${decoded.uid}`;
        }
      } catch {
        // Invalid/expired Firebase token: do not trust fallback when an invalid Bearer token was sent
        return null;
      }
    }
  }

  if (typeof fallbackClientId === 'string') {
    const trimmed = fallbackClientId.trim();
    if (SAFE_ACTOR_ID_RE.test(trimmed)) {
      return trimmed;
    }
  }
  return null;
}

export function registerFeedRoutes(app: Express): void {
  // GET /api/feed/interactions - Fetch aggregated reactions, comments, and current user's active reactions
  app.get('/api/feed/interactions', async (req: Request, res: Response) => {
    if (!isDbConfigured()) {
      return res.status(200).json({ reactions: [], comments: [], userReactions: [], offline: true });
    }

    const rawFeedItemId = typeof req.query['feedItemId'] === 'string' ? req.query['feedItemId'].trim() : '';
    if (rawFeedItemId && !SAFE_ID_RE.test(rawFeedItemId)) {
      return res.status(400).json({ error: 'Identificador de item inválido.' });
    }

    const queryUserId = typeof req.query['userId'] === 'string' ? req.query['userId'] : undefined;
    const actorId = await resolveActorId(req, queryUserId);

    try {
      const reactionsResult = rawFeedItemId
        ? await dbQuery<{ feed_item_id: string; reaction_type: string; count: number }>(
            `SELECT feed_item_id, reaction_type, COUNT(*)::int AS count
             FROM feed_reactions
             WHERE feed_item_id = $1
             GROUP BY feed_item_id, reaction_type`,
            [rawFeedItemId]
          )
        : await dbQuery<{ feed_item_id: string; reaction_type: string; count: number }>(
            `SELECT feed_item_id, reaction_type, COUNT(*)::int AS count
             FROM feed_reactions
             GROUP BY feed_item_id, reaction_type`
          );

      const commentsResult = rawFeedItemId
        ? await dbQuery<{
            id: string;
            feed_item_id: string;
            author_id: string;
            author_name: string;
            author_avatar_url: string | null;
            text: string;
            created_at: string;
          }>(
            `SELECT id, feed_item_id, author_id, author_name, author_avatar_url, text, created_at
             FROM feed_comments
             WHERE feed_item_id = $1
             ORDER BY created_at ASC
             LIMIT 200`,
            [rawFeedItemId]
          )
        : await dbQuery<{
            id: string;
            feed_item_id: string;
            author_id: string;
            author_name: string;
            author_avatar_url: string | null;
            text: string;
            created_at: string;
          }>(
            `SELECT id, feed_item_id, author_id, author_name, author_avatar_url, text, created_at
             FROM feed_comments
             ORDER BY created_at ASC
             LIMIT 1000`
          );

      let userReactions: Array<{ feed_item_id: string; reaction_type: string }> = [];
      if (actorId) {
        const userReactionsResult = rawFeedItemId
          ? await dbQuery<{ feed_item_id: string; reaction_type: string }>(
              `SELECT feed_item_id, reaction_type
               FROM feed_reactions
               WHERE user_id = $1 AND feed_item_id = $2`,
              [actorId, rawFeedItemId]
            )
          : await dbQuery<{ feed_item_id: string; reaction_type: string }>(
              `SELECT feed_item_id, reaction_type
               FROM feed_reactions
               WHERE user_id = $1`,
              [actorId]
            );
        userReactions = userReactionsResult.rows;
      }

      return res.json({
        reactions: reactionsResult.rows,
        comments: commentsResult.rows,
        userReactions,
      });
    } catch (err) {
      console.error('Error fetching feed interactions:', err);
      return res.status(500).json({ error: 'Erro ao buscar interações do feed.' });
    }
  });

  // POST /api/feed/react - Toggle or switch user's reaction on a feed item
  app.post('/api/feed/react', async (req: Request, res: Response) => {
    if (!isDbConfigured()) {
      return res.status(503).json({ error: 'Banco de dados indisponível.' });
    }

    const body = (req.body || {}) as Record<string, unknown>;
    const feedItemId = typeof body['feedItemId'] === 'string' ? body['feedItemId'].trim() : '';
    const reactionType = typeof body['reactionType'] === 'string' ? body['reactionType'].trim() : '';
    const actorId = await resolveActorId(req, body['userId']);

    if (!SAFE_ID_RE.test(feedItemId) || !ALLOWED_REACTIONS.has(reactionType) || !actorId) {
      return res.status(400).json({ error: 'Parâmetros inválidos.' });
    }

    try {
      // Server-side friendship enforcement for remote athlete feed items (`social-run:<ownerUserId>:<runId>`)
      if (feedItemId.startsWith('social-run:')) {
        const parts = feedItemId.split(':');
        const ownerUserId = parts[1] || '';
        if (!ownerUserId) {
          return res.status(400).json({ error: 'Publicação inválida.' });
        }
        if (!actorId.startsWith('fb:')) {
          return res.status(403).json({
            error: 'Entre na sua conta e adicione este atleta como amigo para curtir as publicações.',
            code: 'FRIENDSHIP_REQUIRED',
          });
        }
        const firebaseUid = actorId.slice(3);
        const callerRow = await dbQuery<{ id: string }>(
          'SELECT id FROM users WHERE uid = $1 LIMIT 1',
          [firebaseUid]
        );
        const callerUserId = callerRow.rows[0]?.id;
        if (!callerUserId) {
          return res.status(403).json({
            error: 'Adicione este atleta como amigo para curtir as publicações!',
            code: 'FRIENDSHIP_REQUIRED',
          });
        }
        if (callerUserId !== ownerUserId) {
          const friendship = await dbQuery<{ friend_id: string }>(
            'SELECT friend_id FROM user_friendships WHERE user_id = $1 AND friend_id = $2 LIMIT 1',
            [callerUserId, ownerUserId]
          );
          if (friendship.rows.length === 0) {
            return res.status(403).json({
              error: 'Adicione este atleta como amigo para curtir as publicações!',
              code: 'FRIENDSHIP_REQUIRED',
            });
          }
        }
      }

      const existing = await dbQuery<{ id: number; reaction_type: string }>(
        `SELECT id, reaction_type
         FROM feed_reactions
         WHERE feed_item_id = $1 AND user_id = $2`,
        [feedItemId, actorId]
      );

      const alreadySame = existing.rows.find(r => r.reaction_type === reactionType);
      if (alreadySame) {
        await dbQuery('DELETE FROM feed_reactions WHERE feed_item_id = $1 AND user_id = $2', [
          feedItemId,
          actorId,
        ]);
        return res.json({ success: true, userReactedWith: null });
      }

      // Enforce at most one active reaction per user per item (matches UI toggle semantics)
      if (existing.rows.length > 0) {
        await dbQuery('DELETE FROM feed_reactions WHERE feed_item_id = $1 AND user_id = $2', [
          feedItemId,
          actorId,
        ]);
      }

      await dbQuery(
        `INSERT INTO feed_reactions (feed_item_id, user_id, reaction_type)
         VALUES ($1, $2, $3)
         ON CONFLICT (feed_item_id, user_id, reaction_type) DO NOTHING`,
        [feedItemId, actorId, reactionType]
      );

      return res.json({ success: true, userReactedWith: reactionType });
    } catch (err) {
      console.error('Error toggling feed reaction:', err);
      return res.status(500).json({ error: 'Erro ao registrar reação.' });
    }
  });

  // POST /api/feed/comment - Save a new comment on a feed item
  app.post('/api/feed/comment', async (req: Request, res: Response) => {
    if (!isDbConfigured()) {
      return res.status(503).json({ error: 'Banco de dados indisponível.' });
    }

    const body = (req.body || {}) as Record<string, unknown>;
    const rawId = typeof body['id'] === 'string' ? body['id'].trim() : '';
    const commentId = rawId && SAFE_ID_RE.test(rawId) ? rawId : `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const feedItemId = typeof body['feedItemId'] === 'string' ? body['feedItemId'].trim() : '';
    const authorName = typeof body['authorName'] === 'string' ? body['authorName'].trim().slice(0, 80) : '';
    const text = typeof body['text'] === 'string' ? body['text'].trim().slice(0, 280) : '';
    const authorAvatarUrl = sanitizeAvatarUrl(body['authorAvatarUrl']);
    const actorId = await resolveActorId(req, body['authorId']);

    if (!SAFE_ID_RE.test(feedItemId) || !authorName || !text || !actorId) {
      return res.status(400).json({ error: 'Dados insuficientes ou inválidos.' });
    }

    try {
      const inserted = await dbQuery<{
        id: string;
        feed_item_id: string;
        author_id: string;
        author_name: string;
        author_avatar_url: string | null;
        text: string;
        created_at: string;
      }>(
        `INSERT INTO feed_comments (id, feed_item_id, author_id, author_name, author_avatar_url, text)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (id) DO NOTHING
         RETURNING id, feed_item_id, author_id, author_name, author_avatar_url, text, created_at`,
        [commentId, feedItemId, actorId, authorName, authorAvatarUrl, text]
      );

      return res.status(201).json({
        success: true,
        comment: inserted.rows[0] || {
          id: commentId,
          feed_item_id: feedItemId,
          author_id: actorId,
          author_name: authorName,
          author_avatar_url: authorAvatarUrl,
          text,
          created_at: new Date().toISOString(),
        },
      });
    } catch (err) {
      console.error('Error saving feed comment:', err);
      return res.status(500).json({ error: 'Erro ao salvar comentário.' });
    }
  });

  // DELETE /api/feed/comment/:id - Delete a comment owned by the caller
  app.delete('/api/feed/comment/:id', async (req: Request, res: Response) => {
    if (!isDbConfigured()) {
      return res.status(503).json({ error: 'Banco de dados indisponível.' });
    }

    const commentId = typeof req.params['id'] === 'string' ? req.params['id'].trim() : '';
    const fallbackAuthor =
      typeof req.query['authorId'] === 'string'
        ? req.query['authorId']
        : (req.body as Record<string, unknown> | undefined)?.['authorId'];
    const actorId = await resolveActorId(req, fallbackAuthor);

    if (!SAFE_ID_RE.test(commentId) || !actorId) {
      return res.status(400).json({ error: 'Parâmetros inválidos.' });
    }

    try {
      const deleted = await dbQuery<{ id: string }>(
        'DELETE FROM feed_comments WHERE id = $1 AND author_id = $2 RETURNING id',
        [commentId, actorId]
      );
      return res.json({ success: true, deleted: deleted.rows.length > 0 });
    } catch (err) {
      console.error('Error deleting feed comment:', err);
      return res.status(500).json({ error: 'Erro ao excluir comentário.' });
    }
  });
}
