/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { Express, Request, Response } from 'express';
import { dbQuery, initDatabase, isDbConfigured } from './db.ts';
import { getAppUrl } from './oauthHelpers.ts';
import {
  requireSessionUser,
  resolveSessionUser,
  type AuthenticatedSessionUser,
  type SessionAuthRequest,
} from './sessionAuth.ts';
import { registerSponsorsNearbyRoutes } from './sponsorsNearbyRoutes.ts';

const SPONSOR_ID_RE = /^[a-z0-9-]{2,64}$/;
const INSTALLATION_ID_RE = /^[a-zA-Z0-9-]{16,64}$/;
const MONTH_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;

const ALLOWED_EVENT_TYPES = new Set(['impression', 'click', 'contact_open', 'about_open']);
const ALLOWED_PLACEMENTS = new Set(['meu_diario', 'treinador_ia', 'feed']);
const ALLOWED_CHANNELS = new Set([
  'site',
  'whatsapp',
  'phone',
  'instagram',
  'email',
  'about',
  'contact',
  'card',
]);

// Initial project owner emails (can be extended via ADMIN_EMAILS env var)
const DEFAULT_ADMIN_EMAILS = [
  'nunes.webapp@gmail.com',
  'nuneswebapp@gmail.com',
  'reis.nunesjf@gmail.com',
];

// Simple in-memory sliding-window rate limiter to protect sponsor metrics from spam
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_EVENTS = 120;
const trackRateBuckets = new Map<string, { count: number; resetAt: number }>();

function checkTrackRateLimit(key: string): boolean {
  const now = Date.now();
  const bucket = trackRateBuckets.get(key);
  if (!bucket || now > bucket.resetAt) {
    if (trackRateBuckets.size > 5000) {
      for (const [k, v] of trackRateBuckets.entries()) {
        if (now > v.resetAt) trackRateBuckets.delete(k);
      }
    }
    trackRateBuckets.set(key, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
    return true;
  }
  if (bucket.count >= RATE_LIMIT_MAX_EVENTS) {
    return false;
  }
  bucket.count += 1;
  return true;
}

function isSameOriginRequest(req: Request): boolean {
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

function getAllowedAdminEmails(): Set<string> {
  const set = new Set(DEFAULT_ADMIN_EMAILS.map((e) => e.toLowerCase()));
  const envRaw = process.env['ADMIN_EMAILS'];
  if (typeof envRaw === 'string' && envRaw.trim()) {
    for (const part of envRaw.split(',')) {
      const cleaned = part.trim().toLowerCase();
      if (cleaned && cleaned.includes('@')) {
        set.add(cleaned);
      }
    }
  }
  return set;
}

export function isAdminSessionUser(user: AuthenticatedSessionUser | null | undefined): boolean {
  if (!user || !user.email) return false;
  return getAllowedAdminEmails().has(user.email.trim().toLowerCase());
}

function getCurrentBrazilMonth(): string {
  const now = new Date();
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(now);
  const year = parts.find((p) => p.type === 'year')?.value || String(now.getUTCFullYear());
  const month =
    parts.find((p) => p.type === 'month')?.value || String(now.getUTCMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
}

function shiftMonth(ym: string, deltaMonths: number): string {
  const [yStr, mStr] = ym.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  const d = new Date(Date.UTC(y, m - 1 + deltaMonths, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

function calcGrowthPercent(current: number, previous: number): number | null {
  if (previous <= 0) return null;
  return Math.round(((current - previous) / previous) * 1000) / 10;
}

interface PeriodCounts {
  activeUsers: number;
  newSignups: number;
  sessions: number;
  totalImpressions: number;
  totalClicks: number;
}

async function queryPeriodOverview(startYm: string, endYm: string): Promise<PeriodCounts> {
  // Use PostgreSQL timezone conversion for exact America/Sao_Paulo monthly boundaries
  const startExpr = `((($1 || '-01')::timestamp) AT TIME ZONE 'America/Sao_Paulo')`;
  const endExpr = `((($2 || '-01')::timestamp) AT TIME ZONE 'America/Sao_Paulo')`;

  const [usersRes, sessionsRes, activeRes, eventsRes] = await Promise.all([
    dbQuery<{ new_signups: number }>(
      `SELECT COUNT(*)::int AS new_signups
         FROM users
        WHERE created_at >= ${startExpr}
          AND created_at < ${endExpr}`,
      [startYm, endYm]
    ),
    dbQuery<{ total_sessions: number }>(
      `SELECT COALESCE(SUM(session_count), 0)::int AS total_sessions
         FROM app_session_logs
        WHERE created_at >= ${startExpr}
          AND created_at < ${endExpr}`,
      [startYm, endYm]
    ),
    dbQuery<{ active_users: number }>(
      `SELECT COUNT(DISTINCT actor_key)::int AS active_users
         FROM (
           SELECT ('i:' || installation_id) AS actor_key
             FROM app_session_logs
            WHERE created_at >= ${startExpr} AND created_at < ${endExpr}
           UNION
           SELECT ('i:' || installation_id) AS actor_key
             FROM app_installs
            WHERE last_seen_at >= ${startExpr} AND last_seen_at < ${endExpr}
           UNION
           SELECT ('u:' || id) AS actor_key
             FROM users
            WHERE created_at >= ${startExpr} AND created_at < ${endExpr}
           UNION
           SELECT ('u:' || user_id) AS actor_key
             FROM sessions
            WHERE created_at >= ${startExpr} AND created_at < ${endExpr}
           UNION
           SELECT COALESCE('u:' || user_id, 'i:' || installation_id) AS actor_key
             FROM sponsor_events
            WHERE created_at >= ${startExpr} AND created_at < ${endExpr}
              AND (user_id IS NOT NULL OR installation_id IS NOT NULL)
         ) t`,
      [startYm, endYm]
    ),
    dbQuery<{ impressions: number; clicks: number }>(
      `SELECT
          COUNT(*) FILTER (WHERE event_type = 'impression')::int AS impressions,
          COUNT(*) FILTER (WHERE event_type IN ('click', 'contact_open', 'about_open'))::int AS clicks
         FROM sponsor_events
        WHERE created_at >= ${startExpr}
          AND created_at < ${endExpr}`,
      [startYm, endYm]
    ),
  ]);

  return {
    activeUsers: activeRes.rows[0]?.active_users ?? 0,
    newSignups: usersRes.rows[0]?.new_signups ?? 0,
    sessions: sessionsRes.rows[0]?.total_sessions ?? 0,
    totalImpressions: eventsRes.rows[0]?.impressions ?? 0,
    totalClicks: eventsRes.rows[0]?.clicks ?? 0,
  };
}

export function registerSponsorMetricsRoutes(app: Express): void {
  registerSponsorsNearbyRoutes(app, isAdminSessionUser);

  // Public event ingestion endpoint for sponsor impressions & clicks (Diário, Treinador IA & Feed)
  app.post('/api/sponsors/track', async (req: Request, res: Response) => {
    if (!isSameOriginRequest(req)) {
      res.status(403).json({ ok: false, error: 'Origem não autorizada.' });
      return;
    }

    const clientKey =
      String(req.headers['x-forwarded-for'] || req.ip || 'unknown')
        .split(',')[0]
        .trim() || 'unknown';
    if (!checkTrackRateLimit(clientKey)) {
      res.status(429).json({ ok: false, error: 'Muitas solicitações.' });
      return;
    }

    const sponsorId =
      typeof req.body?.sponsorId === 'string' ? req.body.sponsorId.trim().toLowerCase() : '';
    const eventType =
      typeof req.body?.eventType === 'string' ? req.body.eventType.trim().toLowerCase() : '';
    const placement =
      typeof req.body?.placement === 'string' ? req.body.placement.trim().toLowerCase() : '';
    const rawChannel =
      typeof req.body?.channel === 'string' ? req.body.channel.trim().toLowerCase() : '';
    const rawInstallId =
      typeof req.body?.installationId === 'string' ? req.body.installationId.trim() : '';

    if (!SPONSOR_ID_RE.test(sponsorId)) {
      res.status(400).json({ ok: false, error: 'sponsorId inválido.' });
      return;
    }
    if (!ALLOWED_EVENT_TYPES.has(eventType)) {
      res.status(400).json({ ok: false, error: 'eventType inválido.' });
      return;
    }
    if (!ALLOWED_PLACEMENTS.has(placement)) {
      res.status(400).json({ ok: false, error: 'placement inválido.' });
      return;
    }

    const channel = rawChannel && ALLOWED_CHANNELS.has(rawChannel) ? rawChannel : null;
    const installationId =
      rawInstallId && INSTALLATION_ID_RE.test(rawInstallId) ? rawInstallId : null;

    if (!isDbConfigured()) {
      res.json({ ok: true, persisted: false });
      return;
    }

    try {
      const dbReady = await initDatabase();
      if (!dbReady) {
        res.json({ ok: true, persisted: false });
        return;
      }

      let userId: string | null = null;
      try {
        const sessionUser = await resolveSessionUser(req);
        userId = sessionUser?.id ?? null;
      } catch {
        userId = null;
      }

      await dbQuery(
        `INSERT INTO sponsor_events (sponsor_id, event_type, placement, channel, installation_id, user_id)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [sponsorId, eventType, placement, channel, installationId, userId]
      );

      res.json({ ok: true, persisted: true });
    } catch (err) {
      console.error('Failed to record sponsor metric:', err);
      res.status(500).json({ ok: false, error: 'Erro ao registrar métrica.' });
    }
  });

  // Check if current authenticated user is an admin (server-verified, never trusts client state)
  app.get('/api/admin/me', async (req: Request, res: Response) => {
    try {
      const user = await resolveSessionUser(req);
      res.json({ isAdmin: isAdminSessionUser(user) });
    } catch {
      res.json({ isAdmin: false });
    }
  });

  // Admin-only monthly sponsor report endpoint backed by real Cloud SQL aggregations
  app.get(
    '/api/admin/sponsor-report',
    requireSessionUser,
    async (req: SessionAuthRequest, res: Response) => {
      if (!isAdminSessionUser(req.sessionUser)) {
        res.status(403).json({ error: 'Acesso restrito à administração do aplicativo.' });
        return;
      }

      if (!isDbConfigured()) {
        res.status(503).json({ error: 'Banco de dados não configurado.' });
        return;
      }

      const rawMonth =
        typeof req.query['month'] === 'string' ? req.query['month'].trim() : '';
      const targetMonth = MONTH_RE.test(rawMonth) ? rawMonth : getCurrentBrazilMonth();
      const nextMonth = shiftMonth(targetMonth, 1);
      const prevMonth = shiftMonth(targetMonth, -1);

      try {
        const dbReady = await initDatabase();
        if (!dbReady) {
          res.status(503).json({ error: 'Banco de dados indisponível.' });
          return;
        }

        const startExpr = `((($1 || '-01')::timestamp) AT TIME ZONE 'America/Sao_Paulo')`;
        const endExpr = `((($2 || '-01')::timestamp) AT TIME ZONE 'America/Sao_Paulo')`;

        const [
          currentOverview,
          previousOverview,
          totalUsersRes,
          firstEventRes,
          perSponsorRes,
          prevSponsorRes,
        ] = await Promise.all([
          queryPeriodOverview(targetMonth, nextMonth),
          queryPeriodOverview(prevMonth, targetMonth),
          dbQuery<{ total_users: number }>(
            `SELECT COUNT(*)::int AS total_users FROM users WHERE created_at < ((($1 || '-01')::timestamp) AT TIME ZONE 'America/Sao_Paulo')`,
            [nextMonth]
          ),
          dbQuery<{ first_event_at: string | null }>(
            `SELECT MIN(created_at)::text AS first_event_at FROM sponsor_events`
          ),
          dbQuery<{
            sponsor_id: string;
            impressions_total: number;
            impressions_diario: number;
            impressions_treinador: number;
            impressions_feed: number;
            clicks_total: number;
            clicks_diario: number;
            clicks_treinador: number;
            clicks_feed: number;
            ch_whatsapp: number;
            ch_instagram: number;
            ch_site: number;
            ch_phone: number;
            ch_email: number;
            ch_about: number;
            ch_contact: number;
            ch_card: number;
          }>(
            `SELECT
                sponsor_id,
                COUNT(*) FILTER (WHERE event_type = 'impression')::int AS impressions_total,
                COUNT(*) FILTER (WHERE event_type = 'impression' AND placement = 'meu_diario')::int AS impressions_diario,
                COUNT(*) FILTER (WHERE event_type = 'impression' AND placement = 'treinador_ia')::int AS impressions_treinador,
                COUNT(*) FILTER (WHERE event_type = 'impression' AND placement = 'feed')::int AS impressions_feed,
                COUNT(*) FILTER (WHERE event_type IN ('click', 'contact_open', 'about_open'))::int AS clicks_total,
                COUNT(*) FILTER (WHERE event_type IN ('click', 'contact_open', 'about_open') AND placement = 'meu_diario')::int AS clicks_diario,
                COUNT(*) FILTER (WHERE event_type IN ('click', 'contact_open', 'about_open') AND placement = 'treinador_ia')::int AS clicks_treinador,
                COUNT(*) FILTER (WHERE event_type IN ('click', 'contact_open', 'about_open') AND placement = 'feed')::int AS clicks_feed,
                COUNT(*) FILTER (WHERE event_type = 'click' AND channel = 'whatsapp')::int AS ch_whatsapp,
                COUNT(*) FILTER (WHERE event_type = 'click' AND channel = 'instagram')::int AS ch_instagram,
                COUNT(*) FILTER (WHERE event_type = 'click' AND channel = 'site')::int AS ch_site,
                COUNT(*) FILTER (WHERE event_type = 'click' AND channel = 'phone')::int AS ch_phone,
                COUNT(*) FILTER (WHERE event_type = 'click' AND channel = 'email')::int AS ch_email,
                COUNT(*) FILTER (WHERE event_type = 'about_open' OR channel = 'about')::int AS ch_about,
                COUNT(*) FILTER (WHERE event_type = 'contact_open' OR channel = 'contact')::int AS ch_contact,
                COUNT(*) FILTER (WHERE event_type = 'click' AND (channel = 'card' OR channel IS NULL))::int AS ch_card
               FROM sponsor_events
              WHERE created_at >= ${startExpr}
                AND created_at < ${endExpr}
              GROUP BY sponsor_id`,
            [targetMonth, nextMonth]
          ),
          dbQuery<{
            sponsor_id: string;
            impressions_total: number;
            clicks_total: number;
          }>(
            `SELECT
                sponsor_id,
                COUNT(*) FILTER (WHERE event_type = 'impression')::int AS impressions_total,
                COUNT(*) FILTER (WHERE event_type IN ('click', 'contact_open', 'about_open'))::int AS clicks_total
               FROM sponsor_events
              WHERE created_at >= ${startExpr}
                AND created_at < ${endExpr}
              GROUP BY sponsor_id`,
            [prevMonth, targetMonth]
          ),
        ]);

        const prevBySponsor = new Map<string, { impressions: number; clicks: number }>();
        for (const r of prevSponsorRes.rows) {
          prevBySponsor.set(r.sponsor_id, {
            impressions: r.impressions_total,
            clicks: r.clicks_total,
          });
        }

        const sponsors = perSponsorRes.rows.map((r) => {
          const prev = prevBySponsor.get(r.sponsor_id) || { impressions: 0, clicks: 0 };
          const ctrPercent =
            r.impressions_total > 0
              ? Math.round((r.clicks_total / r.impressions_total) * 1000) / 10
              : 0;
          return {
            sponsorId: r.sponsor_id,
            impressionsTotal: r.impressions_total,
            impressionsDiario: r.impressions_diario,
            impressionsTreinador: r.impressions_treinador,
            impressionsFeed: r.impressions_feed,
            clicksTotal: r.clicks_total,
            clicksDiario: r.clicks_diario,
            clicksTreinador: r.clicks_treinador,
            clicksFeed: r.clicks_feed,
            ctrPercent,
            impressionsGrowthPercent: calcGrowthPercent(r.impressions_total, prev.impressions),
            clicksGrowthPercent: calcGrowthPercent(r.clicks_total, prev.clicks),
            channels: {
              whatsapp: r.ch_whatsapp,
              instagram: r.ch_instagram,
              site: r.ch_site,
              phone: r.ch_phone,
              email: r.ch_email,
              about: r.ch_about,
              contact: r.ch_contact,
              card: r.ch_card,
            },
          };
        });

        res.json({
          month: targetMonth,
          previousMonth: prevMonth,
          generatedAt: new Date().toISOString(),
          trackingStartedAt: firstEventRes.rows[0]?.first_event_at ?? null,
          appMetrics: {
            activeUsers: currentOverview.activeUsers,
            newSignups: currentOverview.newSignups,
            totalRegisteredUsers: totalUsersRes.rows[0]?.total_users ?? 0,
            sessions: currentOverview.sessions,
            totalSponsorImpressions: currentOverview.totalImpressions,
            totalSponsorClicks: currentOverview.totalClicks,
            ctrPercent:
              currentOverview.totalImpressions > 0
                ? Math.round(
                    (currentOverview.totalClicks / currentOverview.totalImpressions) * 1000
                  ) / 10
                : 0,
            previous: previousOverview,
            growth: {
              activeUsersPercent: calcGrowthPercent(
                currentOverview.activeUsers,
                previousOverview.activeUsers
              ),
              newSignupsPercent: calcGrowthPercent(
                currentOverview.newSignups,
                previousOverview.newSignups
              ),
              sessionsPercent: calcGrowthPercent(
                currentOverview.sessions,
                previousOverview.sessions
              ),
              impressionsPercent: calcGrowthPercent(
                currentOverview.totalImpressions,
                previousOverview.totalImpressions
              ),
            },
          },
          sponsors,
        });
      } catch (err) {
        console.error('Failed to build sponsor report:', err);
        res.status(500).json({ error: 'Erro ao gerar relatório de patrocinadores.' });
      }
    }
  );
}
