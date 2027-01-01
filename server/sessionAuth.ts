/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { NextFunction, Request, Response } from 'express';
import { adminAuth } from '../src/lib/firebase-admin.ts';
import { getOrCreateFirebaseUser } from '../src/db/users.ts';
import { dbQuery } from './db.ts';
import { getSessionUserId, SESSION_COOKIE_NAME } from './oauthHelpers.ts';

export interface AuthenticatedSessionUser {
  id: string;
  uid: string | null;
  email: string | null;
  name: string | null;
  profilePicture: string | null;
  authSource: 'firebase' | 'strava' | 'local';
  hasPassword: boolean;
  mustChangePassword: boolean;
}

export interface SessionAuthRequest extends Request {
  sessionUser?: AuthenticatedSessionUser;
}

/**
 * Resolves the authenticated user from either:
 * 1. Firebase ID Token (`Authorization: Bearer <token>`), OR
 * 2. HTTP-only DB session cookie (`corridas_strava_session` — shared by Strava and Direct App accounts).
 */
export async function resolveSessionUser(req: Request): Promise<AuthenticatedSessionUser | null> {
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  const stravaSessionUserId = sid ? await getSessionUserId(sid) : null;

  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token) {
      try {
        const decoded = await adminAuth.verifyIdToken(token);
        if (decoded?.uid) {
          const user = await getOrCreateFirebaseUser(
            decoded.uid,
            decoded.email ?? null,
            decoded.name ?? null,
            decoded.picture ?? null,
            {
              emailVerified: Boolean(decoded.email_verified),
              stravaSessionUserId,
            }
          );
          if (user) {
            return {
              id: user.id,
              uid: user.uid ?? decoded.uid,
              email: user.email ?? decoded.email ?? null,
              name: user.name ?? decoded.name ?? null,
              profilePicture: user.profilePicture ?? decoded.picture ?? null,
              authSource: 'firebase',
              hasPassword: Boolean(user.passwordHash),
              mustChangePassword: Boolean(user.mustChangePassword),
            };
          }
        }
      } catch {
        // Fall through to DB session cookie if Bearer token was expired/invalid
      }
    }
  }

  if (stravaSessionUserId) {
    const userId = stravaSessionUserId;
    if (userId) {
      const result = await dbQuery<{
        id: string;
        uid: string | null;
        email: string | null;
        name: string | null;
        profile_picture: string | null;
        strava_athlete_id: number | null;
        has_password: boolean;
        must_change_password: boolean;
      }>(
        'SELECT id, uid, email, name, profile_picture, strava_athlete_id, (password_hash IS NOT NULL) AS has_password, must_change_password FROM users WHERE id = $1 LIMIT 1',
        [userId]
      );
      const row = result.rows[0];
      if (row) {
        return {
          id: row.id,
          uid: row.uid ?? null,
          email: row.email ?? null,
          name: row.name ?? null,
          profilePicture: row.profile_picture ?? null,
          authSource: row.has_password ? 'local' : row.strava_athlete_id ? 'strava' : 'local',
          hasPassword: Boolean(row.has_password),
          mustChangePassword: Boolean(row.must_change_password),
        };
      }
    }
  }

  return null;
}

export async function requireSessionUser(
  req: SessionAuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const user = await resolveSessionUser(req);
    if (!user) {
      res.status(401).json({
        error: 'Entre na sua conta ou faça seu cadastro direto no app para continuar.',
        code: 'AUTH_REQUIRED',
      });
      return;
    }
    req.sessionUser = user;
    next();
  } catch {
    res.status(401).json({
      error: 'Sessão inválida. Entre novamente na sua conta.',
      code: 'AUTH_REQUIRED',
    });
  }
}
