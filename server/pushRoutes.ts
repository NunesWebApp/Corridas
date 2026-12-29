/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { Express, Request, Response } from 'express';
import * as webpush from 'web-push';
import { dbQuery, initDatabase, isDbConfigured } from './db.ts';
import { SESSION_COOKIE_NAME, getAppUrl, getSessionUserId } from './oauthHelpers.ts';

const INSTALLATION_ID_RE = /^[a-zA-Z0-9-]{16,64}$/;
const BASE64URL_RE = /^[A-Za-z0-9+/_-]+=*$/;
const ALLOWED_PLATFORMS = new Set(['ios', 'android', 'desktop']);

export interface PushNotificationPayload {
  title: string;
  body: string;
  tag?: string;
  url?: string;
  icon?: string;
  badge?: string;
  renotify?: boolean;
}

interface StoredPushSubscriptionRow {
  endpoint: string;
  p256dh: string;
  auth: string;
}

let vapidInitialized = false;

function getVapidConfig(): {
  publicKey: string;
  privateKey: string;
  subject: string;
} | null {
  const publicKey = process.env['VAPID_PUBLIC_KEY']?.trim() || '';
  const privateKey = process.env['VAPID_PRIVATE_KEY']?.trim() || '';
  if (!publicKey || !privateKey) return null;

  const rawSubject = process.env['VAPID_SUBJECT']?.trim() || 'mailto:nuneswebapp@gmail.com';
  const subject =
    rawSubject.startsWith('mailto:') || rawSubject.startsWith('https://')
      ? rawSubject
      : `mailto:${rawSubject}`;

  return { publicKey, privateKey, subject };
}

export function isWebPushConfigured(): boolean {
  return Boolean(getVapidConfig());
}

function ensureVapidConfigured(): boolean {
  const cfg = getVapidConfig();
  if (!cfg) return false;
  if (!vapidInitialized) {
    webpush.setVapidDetails(cfg.subject, cfg.publicKey, cfg.privateKey);
    vapidInitialized = true;
  }
  return true;
}

function isSameOriginMutation(req: Request): boolean {
  const secFetchSite = String(req.headers['sec-fetch-site'] || '').toLowerCase();
  if (secFetchSite === 'cross-site') return false;

  const originHeader = req.headers.origin;
  if (!originHeader || typeof originHeader !== 'string') return true;

  let originHost = '';
  let originUrl = '';
  try {
    const parsed = new URL(originHeader);
    originHost = parsed.host.toLowerCase();
    originUrl = parsed.origin;
  } catch {
    return false;
  }

  const forwardedHost = String(req.headers['x-forwarded-host'] || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  const host = String(req.headers.host || '').trim().toLowerCase();
  if (originHost && (originHost === forwardedHost || originHost === host)) {
    return true;
  }

  try {
    if (originUrl === new URL(getAppUrl()).origin) return true;
  } catch {
    // Ignore invalid APP_URL
  }

  const explicitRedirect = process.env['STRAVA_REDIRECT_URI']?.trim();
  if (explicitRedirect) {
    try {
      if (originUrl === new URL(explicitRedirect).origin) return true;
    } catch {
      // Ignore invalid STRAVA_REDIRECT_URI
    }
  }

  return false;
}

function isSafePushEndpoint(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (trimmed.length < 16 || trimmed.length > 2048) return false;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return false;
  }

  if (parsed.protocol !== 'https:') return false;
  const hostname = parsed.hostname.toLowerCase();
  if (!hostname || hostname === 'localhost' || hostname.endsWith('.local')) return false;
  if (
    /^127\./.test(hostname) ||
    /^10\./.test(hostname) ||
    /^192\.168\./.test(hostname) ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(hostname) ||
    /^169\.254\./.test(hostname) ||
    hostname === '::1' ||
    hostname === '[::1]'
  ) {
    return false;
  }

  return true;
}

function isValidKey(raw: unknown, minLen: number, maxLen: number): raw is string {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  return trimmed.length >= minLen && trimmed.length <= maxLen && BASE64URL_RE.test(trimmed);
}

function parseInstallationId(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  return INSTALLATION_ID_RE.test(trimmed) ? trimmed : null;
}

function sanitizeRelativeUrl(raw?: string): string {
  if (!raw || typeof raw !== 'string') return '/';
  const trimmed = raw.trim();
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) return trimmed;
  return '/';
}

async function sendToStoredSubscriptions(
  rows: StoredPushSubscriptionRow[],
  payload: PushNotificationPayload
): Promise<{ sent: number; removed: number; failed: number }> {
  if (rows.length === 0 || !ensureVapidConfigured()) {
    return { sent: 0, removed: 0, failed: 0 };
  }

  const normalizedPayload = JSON.stringify({
    title: payload.title.slice(0, 120),
    body: payload.body.slice(0, 300),
    tag: payload.tag ? payload.tag.slice(0, 80) : 'corridas-de-rua-push',
    url: sanitizeRelativeUrl(payload.url),
    icon: payload.icon || '/icons/app-logo-192.png',
    badge: payload.badge || '/icons/favicon-32.png',
    renotify: Boolean(payload.renotify),
  });

  let sent = 0;
  let removed = 0;
  let failed = 0;

  await Promise.all(
    rows.map(async row => {
      try {
        await webpush.sendNotification(
          {
            endpoint: row.endpoint,
            keys: { p256dh: row.p256dh, auth: row.auth },
          },
          normalizedPayload,
          { TTL: 60 * 60 * 12 }
        );
        sent++;
      } catch (err: unknown) {
        const statusCode =
          typeof err === 'object' && err !== null && 'statusCode' in err
            ? Number((err as { statusCode?: number }).statusCode)
            : 0;
        if (statusCode === 404 || statusCode === 410) {
          removed++;
          try {
            await dbQuery('DELETE FROM push_subscriptions WHERE endpoint = $1', [row.endpoint]);
          } catch {
            // Best-effort stale subscription cleanup
          }
        } else {
          failed++;
          console.warn('Web Push delivery failed with status:', statusCode || 'unknown');
        }
      }
    })
  );

  return { sent, removed, failed };
}

/**
 * Sends a Web Push notification to all active subscriptions linked to a Strava user_id.
 */
export async function sendPushToUser(
  userId: string,
  payload: PushNotificationPayload
): Promise<boolean> {
  if (!userId || !isDbConfigured() || !isWebPushConfigured()) return false;
  try {
    const dbReady = await initDatabase();
    if (!dbReady) return false;
    const result = await dbQuery<StoredPushSubscriptionRow>(
      `SELECT endpoint, p256dh, auth
       FROM push_subscriptions
       WHERE user_id = $1 AND enabled = TRUE
       LIMIT 20`,
      [userId]
    );
    const stats = await sendToStoredSubscriptions(result.rows, payload);
    return stats.sent > 0;
  } catch (err) {
    console.warn('sendPushToUser error:', err);
    return false;
  }
}

/**
 * Sends a Web Push notification to all active subscriptions linked to an anonymous installation_id.
 */
export async function sendPushToInstallation(
  installationId: string,
  payload: PushNotificationPayload
): Promise<boolean> {
  const cleanId = parseInstallationId(installationId);
  if (!cleanId || !isDbConfigured() || !isWebPushConfigured()) return false;
  try {
    const dbReady = await initDatabase();
    if (!dbReady) return false;
    const result = await dbQuery<StoredPushSubscriptionRow>(
      `SELECT endpoint, p256dh, auth
       FROM push_subscriptions
       WHERE installation_id = $1 AND enabled = TRUE
       LIMIT 10`,
      [cleanId]
    );
    const stats = await sendToStoredSubscriptions(result.rows, payload);
    return stats.sent > 0;
  } catch (err) {
    console.warn('sendPushToInstallation error:', err);
    return false;
  }
}

export function registerPushRoutes(app: Express): void {
  // Returns ONLY the public VAPID key (never exposes private key)
  app.get('/api/push/vapid-public-key', (_req: Request, res: Response) => {
    const cfg = getVapidConfig();
    if (!cfg) {
      res.json({ configured: false, publicKey: null });
      return;
    }
    res.json({ configured: true, publicKey: cfg.publicKey });
  });

  // Save/update browser PushSubscription in PostgreSQL
  app.post('/api/push/subscribe', async (req: Request, res: Response) => {
    if (!isSameOriginMutation(req)) {
      res.status(403).json({ ok: false, error: 'Origem não autorizada.' });
      return;
    }

    if (!isDbConfigured()) {
      res.status(503).json({ ok: false, error: 'Banco de dados não configurado.' });
      return;
    }

    const sub = req.body?.subscription as
      | { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } }
      | undefined;

    if (
      !sub ||
      !isSafePushEndpoint(sub.endpoint) ||
      !isValidKey(sub.keys?.p256dh, 20, 200) ||
      !isValidKey(sub.keys?.auth, 10, 100)
    ) {
      res.status(400).json({ ok: false, error: 'Inscrição push inválida.' });
      return;
    }

    const installationId = parseInstallationId(req.body?.installation_id);
    const rawPlatform = typeof req.body?.platform === 'string' ? req.body.platform : 'desktop';
    const platform = ALLOWED_PLATFORMS.has(rawPlatform) ? rawPlatform : 'desktop';
    const userAgent =
      typeof req.headers['user-agent'] === 'string'
        ? req.headers['user-agent'].slice(0, 300)
        : null;

    try {
      const dbReady = await initDatabase();
      if (!dbReady) {
        res.status(503).json({ ok: false, error: 'Banco de dados indisponível.' });
        return;
      }

      // Bind authenticated Strava user_id strictly from HTTP-only session cookie
      const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
      const userId = sid ? await getSessionUserId(sid) : null;

      await dbQuery(
        `INSERT INTO push_subscriptions (
           endpoint, p256dh, auth, installation_id, user_id, platform, user_agent, enabled, created_at, updated_at
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, TRUE, NOW(), NOW())
         ON CONFLICT (endpoint) DO UPDATE SET
           p256dh = EXCLUDED.p256dh,
           auth = EXCLUDED.auth,
           installation_id = COALESCE(EXCLUDED.installation_id, push_subscriptions.installation_id),
           user_id = COALESCE(EXCLUDED.user_id, push_subscriptions.user_id),
           platform = EXCLUDED.platform,
           user_agent = EXCLUDED.user_agent,
           enabled = TRUE,
           updated_at = NOW()`,
        [
          sub.endpoint.trim(),
          sub.keys.p256dh.trim(),
          sub.keys.auth.trim(),
          installationId,
          userId,
          platform,
          userAgent,
        ]
      );

      res.json({ ok: true, pushConfigured: isWebPushConfigured() });
    } catch (err) {
      console.error('Failed to save push subscription:', err);
      res.status(500).json({ ok: false, error: 'Erro ao salvar inscrição push.' });
    }
  });

  // Remove/unsubscribe browser PushSubscription
  app.post('/api/push/unsubscribe', async (req: Request, res: Response) => {
    if (!isSameOriginMutation(req)) {
      res.status(403).json({ ok: false, error: 'Origem não autorizada.' });
      return;
    }

    if (!isDbConfigured()) {
      res.json({ ok: true });
      return;
    }

    const endpoint = req.body?.endpoint;
    const installationId = parseInstallationId(req.body?.installation_id);

    if (!isSafePushEndpoint(endpoint) && !installationId) {
      res.status(400).json({ ok: false, error: 'Informe endpoint ou installation_id válido.' });
      return;
    }

    try {
      const dbReady = await initDatabase();
      if (!dbReady) {
        res.status(503).json({ ok: false, error: 'Banco de dados indisponível.' });
        return;
      }

      if (isSafePushEndpoint(endpoint)) {
        await dbQuery('DELETE FROM push_subscriptions WHERE endpoint = $1', [endpoint.trim()]);
      } else if (installationId) {
        await dbQuery('DELETE FROM push_subscriptions WHERE installation_id = $1', [
          installationId,
        ]);
      }

      res.json({ ok: true });
    } catch (err) {
      console.error('Failed to unsubscribe push:', err);
      res.status(500).json({ ok: false, error: 'Erro ao desativar notificações push.' });
    }
  });

  // Sends a test Web Push strictly to the caller's own subscription
  app.post('/api/push/test', async (req: Request, res: Response) => {
    if (!isSameOriginMutation(req)) {
      res.status(403).json({ ok: false, error: 'Origem não autorizada.' });
      return;
    }

    if (!isWebPushConfigured()) {
      res.status(503).json({
        ok: false,
        error: 'Chaves VAPID não configuradas no servidor.',
      });
      return;
    }

    if (!isDbConfigured()) {
      res.status(503).json({ ok: false, error: 'Banco de dados não configurado.' });
      return;
    }

    const endpoint = req.body?.endpoint;
    const installationId = parseInstallationId(req.body?.installation_id);
    const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
    const userId = sid ? await getSessionUserId(sid) : null;

    if (!isSafePushEndpoint(endpoint) && !installationId && !userId) {
      res.status(400).json({ ok: false, error: 'Inscrição push não encontrada.' });
      return;
    }

    try {
      const dbReady = await initDatabase();
      if (!dbReady) {
        res.status(503).json({ ok: false, error: 'Banco de dados indisponível.' });
        return;
      }

      let rows: StoredPushSubscriptionRow[] = [];
      if (isSafePushEndpoint(endpoint) && (installationId || userId)) {
        const q = await dbQuery<StoredPushSubscriptionRow>(
          `SELECT endpoint, p256dh, auth FROM push_subscriptions
           WHERE endpoint = $1 AND enabled = TRUE
             AND (($2::text IS NOT NULL AND installation_id = $2) OR ($3::text IS NOT NULL AND user_id = $3))
           LIMIT 1`,
          [endpoint.trim(), installationId, userId]
        );
        rows = q.rows;
      } else if (installationId) {
        const q = await dbQuery<StoredPushSubscriptionRow>(
          'SELECT endpoint, p256dh, auth FROM push_subscriptions WHERE installation_id = $1 AND enabled = TRUE LIMIT 5',
          [installationId]
        );
        rows = q.rows;
      } else if (userId) {
        const q = await dbQuery<StoredPushSubscriptionRow>(
          'SELECT endpoint, p256dh, auth FROM push_subscriptions WHERE user_id = $1 AND enabled = TRUE LIMIT 5',
          [userId]
        );
        rows = q.rows;
      }

      if (rows.length === 0) {
        res.status(404).json({ ok: false, error: 'Nenhuma inscrição push ativa encontrada.' });
        return;
      }

      const stats = await sendToStoredSubscriptions(rows, {
        title: 'Corridas de Rua',
        body: 'Notificações Push ativadas! Você receberá avisos do Treinador IA e do Strava.',
        tag: 'corridas-test-push',
        url: '/',
        renotify: true,
      });

      res.json({ ok: stats.sent > 0, ...stats });
    } catch (err) {
      console.error('Test push failed:', err);
      res.status(500).json({ ok: false, error: 'Falha ao enviar push de teste.' });
    }
  });
}
