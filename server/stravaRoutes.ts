/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { Express, Request, Response } from 'express';
import { dbQuery, initDatabase, isDbConfigured } from './db.ts';
import {
  SESSION_COOKIE_NAME,
  STATE_COOKIE_NAME,
  consumeOAuthState,
  createDbSession,
  createOAuthState,
  deleteDbSession,
  getCookieOptions,
  getExplicitStravaCallbackDomain,
  getSessionUserId,
  getStravaCallbackDomain,
  getStravaRedirectUri,
  isAllowedRequestOrigin,
  renderOAuthCallbackHtml,
  timingSafeEqualStr,
} from './oauthHelpers.ts';
import {
  buildStravaAuthorizeUrl,
  disconnectStravaAccount,
  exchangeCodeForTokens,
  getUserSyncedRuns,
  handleStravaWebhookActivityEvent,
  syncAthleteActivities,
  upsertUserAndStravaConnection,
} from './stravaService.ts';

function getMissingConfig(): string[] {
  const missing: string[] = [];
  if (!isDbConfigured()) missing.push('SQL_HOST');
  if (!process.env['STRAVA_CLIENT_ID']?.trim()) missing.push('STRAVA_CLIENT_ID');
  if (!process.env['STRAVA_CLIENT_SECRET']?.trim()) missing.push('STRAVA_CLIENT_SECRET');
  return missing;
}

export function registerStravaRoutes(app: Express): void {
  // Status endpoint (never returns tokens)
  app.get('/api/strava/status', async (req: Request, res: Response) => {
    const redirectUri = getStravaRedirectUri(req);
    const callbackDomain = getStravaCallbackDomain(req);
    const customCallbackDomain = getExplicitStravaCallbackDomain();
    const missingConfig = getMissingConfig();
    if (missingConfig.length > 0) {
      res.json({
        configured: false,
        missingConfig,
        connected: false,
        redirectUri,
        callbackDomain,
        customCallbackDomain,
      });
      return;
    }

    try {
      const dbReady = await initDatabase();
      if (!dbReady) {
        res.status(500).json({ error: 'Banco de dados indisponível no momento.' });
        return;
      }
      const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
      const userId = await getSessionUserId(sid);
      if (!userId) {
        res.json({
          configured: true,
          connected: false,
          redirectUri,
          callbackDomain,
          customCallbackDomain,
        });
        return;
      }

      const result = await dbQuery<{
        name: string | null;
        profile_picture: string | null;
        strava_athlete_id: string;
        last_synced_at: string | null;
      }>(
        `SELECT u.name, u.profile_picture, sc.strava_athlete_id, sc.last_synced_at
         FROM strava_connections sc
         JOIN users u ON u.id = sc.user_id
         WHERE sc.user_id = $1
         LIMIT 1`,
        [userId]
      );

      const row = result.rows[0];
      if (!row) {
        res.json({
          configured: true,
          connected: false,
          redirectUri,
          callbackDomain,
          customCallbackDomain,
        });
        return;
      }

      const countRes = await dbQuery<{ count: string }>(
        'SELECT COUNT(*)::text AS count FROM runs WHERE user_id = $1',
        [userId]
      );

      res.json({
        configured: true,
        connected: true,
        athlete: {
          id: Number(row.strava_athlete_id),
          name: row.name || `Atleta #${row.strava_athlete_id}`,
          avatar: row.profile_picture || undefined,
        },
        lastSyncedAt: row.last_synced_at,
        syncedRunsCount: Number(countRes.rows[0]?.count || 0),
        redirectUri,
        callbackDomain,
        customCallbackDomain,
      });
    } catch (err) {
      console.error('Error reading Strava status:', err);
      res.status(500).json({ error: 'Erro ao consultar status do Strava.' });
    }
  });

  // Start OAuth flow: stores CSRF state in PostgreSQL + sets browser-bound cookie
  app.get('/api/strava/connect', async (req: Request, res: Response) => {
    const missingConfig = getMissingConfig();
    if (missingConfig.length > 0) {
      if (req.query['mode'] === 'redirect') {
        res.redirect('/?strava=error&reason=config');
        return;
      }
      res.status(400).json({
        error: `Configuração pendente no servidor: ${missingConfig.join(', ')}`,
        missingConfig,
      });
      return;
    }

    try {
      const dbReady = await initDatabase();
      if (!dbReady) {
        if (req.query['mode'] === 'redirect') {
          res.redirect('/?strava=error&reason=db');
          return;
        }
        res.status(500).json({ error: 'Não foi possível conectar ao PostgreSQL.' });
        return;
      }

      const { state, nonce } = await createOAuthState();
      res.cookie(STATE_COOKIE_NAME, nonce, getCookieOptions(req, 15 * 60 * 1000));

      const url = buildStravaAuthorizeUrl(state, getStravaRedirectUri(req));
      if (req.query['mode'] === 'redirect') {
        res.redirect(url);
        return;
      }
      res.json({ url });
    } catch (err) {
      console.error('Error starting Strava OAuth:', err);
      if (req.query['mode'] === 'redirect') {
        res.redirect('/?strava=error&reason=db');
        return;
      }
      res.status(500).json({ error: 'Erro ao iniciar autenticação com o Strava.' });
    }
  });

  // OAuth callback (both with and without trailing slash)
  app.get(['/api/strava/callback', '/api/strava/callback/'], async (req: Request, res: Response) => {
    const error = typeof req.query['error'] === 'string' ? req.query['error'] : undefined;
    const code = typeof req.query['code'] === 'string' ? req.query['code'] : undefined;
    const state = typeof req.query['state'] === 'string' ? req.query['state'] : undefined;
    const scope = typeof req.query['scope'] === 'string' ? req.query['scope'] : undefined;
    const stateNonce = req.cookies?.[STATE_COOKIE_NAME] as string | undefined;

    res.clearCookie(STATE_COOKIE_NAME, getCookieOptions(req));

    if (error) {
      res
        .status(400)
        .type('html')
        .send(renderOAuthCallbackHtml(false, 'Autorização cancelada no Strava.', 'denied'));
      return;
    }

    if (getMissingConfig().length > 0) {
      res
        .status(400)
        .type('html')
        .send(renderOAuthCallbackHtml(false, 'Variáveis do Strava/Banco não configuradas.', 'config'));
      return;
    }

    try {
      const dbReady = await initDatabase();
      if (!dbReady) {
        res
          .status(500)
          .type('html')
          .send(renderOAuthCallbackHtml(false, 'Não foi possível conectar ao banco PostgreSQL.', 'db'));
        return;
      }

      const validState = await consumeOAuthState(state, stateNonce);
      if (!code || !validState) {
        console.warn('Strava OAuth state validation failed:', {
          hasCode: Boolean(code),
          hasState: Boolean(state),
          hasStateCookie: Boolean(stateNonce),
        });
        res
          .status(400)
          .type('html')
          .send(
            renderOAuthCallbackHtml(
              false,
              'Estado OAuth inválido ou expirado. Tente conectar novamente pelo navegador.',
              'state'
            )
          );
        return;
      }

      const tokenData = await exchangeCodeForTokens(code);
      const { userId } = await upsertUserAndStravaConnection(tokenData, scope);
      const rawSession = await createDbSession(userId);

      res.cookie(SESSION_COOKIE_NAME, rawSession, getCookieOptions(req, 30 * 24 * 60 * 60 * 1000));

      // Trigger initial history import (best-effort so login still succeeds if rate-limited)
      try {
        await syncAthleteActivities(userId, { perPage: 50, maxPages: 3 });
      } catch (syncErr) {
        console.warn('Initial Strava sync warning:', syncErr);
      }

      res.type('html').send(renderOAuthCallbackHtml(true));
    } catch (err) {
      console.error('Strava OAuth callback error:', err);
      res
        .status(500)
        .type('html')
        .send(renderOAuthCallbackHtml(false, 'Falha ao finalizar a conexão com o Strava.', 'token'));
    }
  });

  // Get authenticated user's synced runs from PostgreSQL
  app.get('/api/strava/activities', async (req: Request, res: Response) => {
    if (!isDbConfigured()) {
      res.status(500).json({ error: 'Banco de dados indisponível no momento.' });
      return;
    }
    try {
      await initDatabase();
      const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
      const userId = await getSessionUserId(sid);
      if (!userId) {
        res.status(401).json({ error: 'Usuário não conectado ao Strava.' });
        return;
      }
      const runs = await getUserSyncedRuns(userId);
      res.json({ runs });
    } catch (err) {
      console.error('Error loading synced Strava runs:', err);
      res.status(500).json({ error: 'Erro ao carregar corridas sincronizadas.' });
    }
  });

  // Manual sync endpoint (auto-refreshes Strava token if expired)
  app.post('/api/strava/sync', async (req: Request, res: Response) => {
    if (!isAllowedRequestOrigin(req.headers.origin, req)) {
      res.status(403).json({ error: 'Origem não autorizada.' });
      return;
    }
    if (getMissingConfig().length > 0) {
      res.status(400).json({ error: 'Configuração Strava/Banco pendente no servidor.' });
      return;
    }
    try {
      await initDatabase();
      const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
      const userId = await getSessionUserId(sid);
      if (!userId) {
        res.status(401).json({ error: 'Conecte sua conta Strava primeiro.' });
        return;
      }
      const syncResult = await syncAthleteActivities(userId, { perPage: 50, maxPages: 3 });
      res.json(syncResult);
    } catch (err) {
      console.error('Strava manual sync error:', err);
      res.status(500).json({ error: 'Erro ao sincronizar corridas com o Strava.' });
    }
  });

  // Disconnect & revoke token on Strava
  app.post('/api/strava/disconnect', async (req: Request, res: Response) => {
    if (!isAllowedRequestOrigin(req.headers.origin, req)) {
      res.status(403).json({ error: 'Origem não autorizada.' });
      return;
    }
    try {
      const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
      const userId = await getSessionUserId(sid);
      if (userId && isDbConfigured()) {
        await disconnectStravaAccount(userId);
      } else {
        await deleteDbSession(sid);
      }
      res.clearCookie(SESSION_COOKIE_NAME, getCookieOptions(req));
      res.json({ ok: true });
    } catch (err) {
      console.error('Strava disconnect error:', err);
      res.status(500).json({ error: 'Erro ao desconectar conta Strava.' });
    }
  });

  // Strava Webhook validation (GET hub.challenge)
  app.get('/api/strava/webhook', (req: Request, res: Response) => {
    const verifyToken = process.env['STRAVA_VERIFY_TOKEN']?.trim();
    const mode = typeof req.query['hub.mode'] === 'string' ? req.query['hub.mode'] : '';
    const token = typeof req.query['hub.verify_token'] === 'string' ? req.query['hub.verify_token'] : '';
    const challenge = typeof req.query['hub.challenge'] === 'string' ? req.query['hub.challenge'] : '';

    if (
      verifyToken &&
      mode === 'subscribe' &&
      challenge &&
      timingSafeEqualStr(token, verifyToken)
    ) {
      res.json({ 'hub.challenge': challenge });
      return;
    }
    res.status(403).json({ error: 'Token de verificação do webhook inválido.' });
  });

  // Strava Webhook event receiver (POST) — must respond 200 within 2 seconds
  app.post('/api/strava/webhook', (req: Request, res: Response) => {
    res.status(200).send('EVENT_RECEIVED');

    if (!isDbConfigured()) return;

    const payload = req.body as {
      object_type?: string;
      aspect_type?: string;
      owner_id?: number;
      object_id?: number;
    };

    const ownerId = Number(payload?.owner_id);
    const objectId = Number(payload?.object_id);
    if (
      payload?.object_type === 'activity' &&
      (payload.aspect_type === 'create' ||
        payload.aspect_type === 'update' ||
        payload.aspect_type === 'delete') &&
      Number.isSafeInteger(ownerId) &&
      ownerId > 0 &&
      Number.isSafeInteger(objectId) &&
      objectId > 0
    ) {
      void initDatabase()
        .then(ready =>
          ready
            ? handleStravaWebhookActivityEvent(
                ownerId,
                objectId,
                payload.aspect_type as 'create' | 'update' | 'delete'
              )
            : undefined
        )
        .catch(err => {
          console.error('Webhook background processing failed:', err);
        });
    }
  });
}
