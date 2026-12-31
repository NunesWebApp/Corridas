/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { Express, Request, Response } from 'express';
import { dbQuery, getPool, initDatabase, isDbConfigured } from './db.ts';
import { getAppUrl } from './oauthHelpers.ts';

const INSTALLATION_ID_RE = /^[a-zA-Z0-9-]{16,64}$/;
const RUN_ID_RE = /^[a-zA-Z0-9_.:-]{1,100}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const START_TIME_RE = /^\d{2}:\d{2}$/;
const APP_VERSION_RE = /^[0-9a-zA-Z._-]{1,24}$/;
const STRAVA_URL_RE = /^https:\/\/www\.strava\.com\/activities\/\d+$/;
const STRAVA_ID_RE = /^\d{1,40}$/;

const ALLOWED_PLATFORMS = new Set(['ios', 'android', 'desktop']);
const ALLOWED_TYPES = new Set(['Treino', 'Leve', 'Longão', 'Intervalado', 'Ritmo', 'Prova', 'Trail']);
const ALLOWED_WEATHER = new Set(['Sol', 'Chuva', 'Vento']);
const ALLOWED_SOURCES = new Set(['manual', 'strava_file', 'strava_api', 'gps_live']);

const MAX_SYNC_BATCH = 200;

interface SanitizedLap {
  distanceKm: number;
  timeSeconds: number;
  paceSeconds: number;
}

interface SanitizedSegment {
  distanceKm: number;
  timeSeconds: number;
}

interface SanitizedOfflineRun {
  id: string;
  date: string;
  startTime: string | null;
  distance: number;
  timeSeconds: number;
  paceSeconds: number;
  type: string;
  notes: string | null;
  elevationGain: number | null;
  temperature: number | null;
  weather: string | null;
  avgHr: number | null;
  maxHr: number | null;
  avgCadence: number | null;
  maxCadence: number | null;
  avgWatts: number | null;
  gapPaceSeconds: number | null;
  laps: SanitizedLap[] | null;
  warmup: SanitizedSegment | null;
  cooldown: SanitizedSegment | null;
  shoeId: string | null;
  planWorkoutId: string | null;
  stravaActivityId: string | null;
  stravaUrl: string | null;
  summaryPolyline: string | null;
  source: string | null;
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

  const forwardedHost = String(req.headers['x-forwarded-host'] || '').split(',')[0].trim().toLowerCase();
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

function parseInstallationId(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  return INSTALLATION_ID_RE.test(trimmed) ? trimmed : null;
}

function parsePlatform(raw: unknown): 'ios' | 'android' | 'desktop' {
  if (typeof raw === 'string' && ALLOWED_PLATFORMS.has(raw)) {
    return raw as 'ios' | 'android' | 'desktop';
  }
  return 'desktop';
}

function parseAppVersion(raw: unknown): string {
  if (typeof raw === 'string' && APP_VERSION_RE.test(raw.trim())) {
    return raw.trim();
  }
  return '2.0.0';
}

function sanitizeSegment(raw: unknown): SanitizedSegment | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const distanceKm = Number(obj.distanceKm);
  const timeSeconds = Number(obj.timeSeconds);
  if (!Number.isFinite(distanceKm) || distanceKm <= 0 || distanceKm > 100) return null;
  if (!Number.isFinite(timeSeconds) || timeSeconds <= 0 || timeSeconds > 86400) return null;
  return { distanceKm, timeSeconds };
}

function sanitizeOfflineRun(raw: unknown): SanitizedOfflineRun | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;

  const id = typeof r.id === 'string' ? r.id.trim() : '';
  if (!RUN_ID_RE.test(id)) return null;

  const date = typeof r.date === 'string' ? r.date.trim() : '';
  if (!DATE_RE.test(date)) return null;

  const distance = Number(r.distance);
  if (!Number.isFinite(distance) || distance <= 0 || distance > 500) return null;

  let timeSeconds = Number(r.timeSeconds);
  let paceSeconds = Number(r.paceSeconds);
  if (Number.isFinite(timeSeconds) && timeSeconds > 0 && timeSeconds <= 604800) {
    paceSeconds = timeSeconds / distance;
  } else if (Number.isFinite(paceSeconds) && paceSeconds > 0 && paceSeconds <= 7200) {
    timeSeconds = paceSeconds * distance;
  } else {
    return null;
  }

  const type = typeof r.type === 'string' && ALLOWED_TYPES.has(r.type) ? r.type : 'Treino';
  const startTime =
    typeof r.startTime === 'string' && START_TIME_RE.test(r.startTime.trim())
      ? r.startTime.trim()
      : null;

  const notes =
    typeof r.notes === 'string' && r.notes.trim()
      ? r.notes.trim().slice(0, 2000)
      : null;

  const rawEle = Number(r.elevationGain);
  const elevationGain =
    r.elevationGain !== null && r.elevationGain !== undefined && r.elevationGain !== '' &&
    Number.isFinite(rawEle) && rawEle >= 0 && rawEle <= 15000
      ? Math.round(rawEle)
      : null;

  const rawTemp = Number(r.temperature);
  const temperature =
    r.temperature !== null && r.temperature !== undefined && r.temperature !== '' &&
    Number.isFinite(rawTemp) && rawTemp >= -30 && rawTemp <= 65
      ? Math.round(rawTemp * 10) / 10
      : null;

  const weather =
    typeof r.weather === 'string' && ALLOWED_WEATHER.has(r.weather) ? r.weather : null;

  const rawAvgHr = Number(r.avgHr);
  const avgHr =
    r.avgHr !== null && r.avgHr !== undefined && r.avgHr !== '' &&
    Number.isFinite(rawAvgHr) && rawAvgHr >= 40 && rawAvgHr <= 240
      ? Math.round(rawAvgHr)
      : null;

  const rawMaxHr = Number(r.maxHr);
  const maxHr =
    r.maxHr !== null && r.maxHr !== undefined && r.maxHr !== '' &&
    Number.isFinite(rawMaxHr) && rawMaxHr >= 50 && rawMaxHr <= 250 &&
    (avgHr === null || rawMaxHr >= avgHr)
      ? Math.round(rawMaxHr)
      : null;

  const rawAvgCad = Number(r.avgCadence);
  const avgCadence =
    r.avgCadence !== null && r.avgCadence !== undefined && r.avgCadence !== '' &&
    Number.isFinite(rawAvgCad) && rawAvgCad >= 80 && rawAvgCad <= 260
      ? Math.round(rawAvgCad)
      : null;

  const rawMaxCad = Number(r.maxCadence);
  const maxCadence =
    r.maxCadence !== null && r.maxCadence !== undefined && r.maxCadence !== '' &&
    Number.isFinite(rawMaxCad) && rawMaxCad >= 80 && rawMaxCad <= 280 &&
    (avgCadence === null || rawMaxCad >= avgCadence)
      ? Math.round(rawMaxCad)
      : null;

  const rawAvgWatts = Number(r.avgWatts);
  const avgWatts =
    r.avgWatts !== null && r.avgWatts !== undefined && r.avgWatts !== '' &&
    Number.isFinite(rawAvgWatts) && rawAvgWatts >= 40 && rawAvgWatts <= 1000
      ? Math.round(rawAvgWatts)
      : null;

  const rawGap = Number(r.gapPaceSeconds);
  const gapPaceSeconds =
    r.gapPaceSeconds !== null && r.gapPaceSeconds !== undefined && r.gapPaceSeconds !== '' &&
    Number.isFinite(rawGap) && rawGap >= 120 && rawGap <= 1800
      ? Math.round(rawGap * 10) / 10
      : null;

  let laps: SanitizedLap[] | null = null;
  if (Array.isArray(r.laps) && r.laps.length > 0) {
    const cleanLaps: SanitizedLap[] = [];
    for (const item of r.laps.slice(0, 200)) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Record<string, unknown>;
      const d = Number(obj.distanceKm);
      const t = Number(obj.timeSeconds);
      if (!Number.isFinite(d) || d <= 0 || d > 100) continue;
      if (!Number.isFinite(t) || t <= 0 || t > 86400) continue;
      const pRaw = Number(obj.paceSeconds);
      const p = Number.isFinite(pRaw) && pRaw > 0 && pRaw <= 7200 ? pRaw : t / d;
      cleanLaps.push({ distanceKm: d, timeSeconds: t, paceSeconds: p });
    }
    if (cleanLaps.length > 0) laps = cleanLaps;
  }

  const warmup = sanitizeSegment(r.warmup);
  const cooldown = sanitizeSegment(r.cooldown);

  const shoeId =
    typeof r.shoeId === 'string' && r.shoeId.trim() ? r.shoeId.trim().slice(0, 100) : null;
  const planWorkoutId =
    typeof r.planWorkoutId === 'string' && r.planWorkoutId.trim()
      ? r.planWorkoutId.trim().slice(0, 150)
      : null;
  const stravaActivityId =
    typeof r.stravaActivityId === 'string' && STRAVA_ID_RE.test(r.stravaActivityId.trim())
      ? r.stravaActivityId.trim()
      : null;
  const stravaUrl =
    typeof r.stravaUrl === 'string' && STRAVA_URL_RE.test(r.stravaUrl.trim())
      ? r.stravaUrl.trim()
      : null;
  const summaryPolyline =
    typeof r.summaryPolyline === 'string' && r.summaryPolyline.length > 0
      ? r.summaryPolyline.slice(0, 10000)
      : null;
  const source =
    typeof r.source === 'string' && ALLOWED_SOURCES.has(r.source) ? r.source : null;

  return {
    id,
    date,
    startTime,
    distance,
    timeSeconds,
    paceSeconds,
    type,
    notes,
    elevationGain,
    temperature,
    weather,
    avgHr,
    maxHr,
    avgCadence,
    maxCadence,
    avgWatts,
    gapPaceSeconds,
    laps,
    warmup,
    cooldown,
    shoeId,
    planWorkoutId,
    stravaActivityId,
    stravaUrl,
    summaryPolyline,
    source,
  };
}

export function registerTelemetryAndSyncRoutes(app: Express): void {
  // PWA installation & presence telemetry ping (supports flushing queued offline pings via `count`)
  app.post('/api/telemetry/ping', async (req: Request, res: Response) => {
    if (!isSameOriginMutation(req)) {
      res.status(403).json({ ok: false, error: 'Origem não autorizada.' });
      return;
    }

    const installationId = parseInstallationId(req.body?.installation_id);
    if (!installationId) {
      res.status(400).json({ ok: false, error: 'installation_id inválido.' });
      return;
    }

    if (typeof req.body?.is_pwa !== 'boolean') {
      res.status(400).json({ ok: false, error: 'is_pwa deve ser booleano.' });
      return;
    }

    const isPwa: boolean = req.body.is_pwa;
    const platform = parsePlatform(req.body?.platform);
    const appVersion = parseAppVersion(req.body?.app_version);
    const rawCount = Number(req.body?.count);
    const incrementBy = Number.isFinite(rawCount) ? Math.min(50, Math.max(1, Math.floor(rawCount))) : 1;

    if (!isDbConfigured()) {
      res.status(503).json({ ok: false, error: 'Banco de dados não configurado.' });
      return;
    }

    try {
      const dbReady = await initDatabase();
      if (!dbReady) {
        res.status(503).json({ ok: false, error: 'Banco de dados indisponível.' });
        return;
      }

      await dbQuery(
        `INSERT INTO app_installs (installation_id, is_pwa, platform, app_version, first_seen_at, last_seen_at, access_count)
         VALUES ($1, $2, $3, $4, NOW(), NOW(), $5)
         ON CONFLICT (installation_id) DO UPDATE SET
           is_pwa = EXCLUDED.is_pwa,
           platform = EXCLUDED.platform,
           app_version = EXCLUDED.app_version,
           last_seen_at = NOW(),
           access_count = app_installs.access_count + EXCLUDED.access_count`,
        [installationId, isPwa, platform, appVersion, incrementBy]
      );

      try {
        await dbQuery(
          `INSERT INTO app_session_logs (installation_id, platform, is_pwa, session_count)
           VALUES ($1, $2, $3, $4)`,
          [installationId, platform, isPwa, incrementBy]
        );
      } catch (logErr) {
        console.warn('Could not insert app_session_logs:', logErr);
      }

      res.json({ ok: true });
    } catch (err) {
      console.error('Telemetry ping failed:', err);
      res.status(500).json({ ok: false, error: 'Erro ao registrar acesso.' });
    }
  });

  // Batch upsert offline/online runs scoped strictly to the anonymous installation_id
  app.post('/api/runs/sync', async (req: Request, res: Response) => {
    if (!isSameOriginMutation(req)) {
      res.status(403).json({ ok: false, error: 'Origem não autorizada.' });
      return;
    }

    const installationId = parseInstallationId(req.body?.installation_id);
    if (!installationId) {
      res.status(400).json({ ok: false, error: 'installation_id inválido.' });
      return;
    }

    const rawRuns = req.body?.runs;
    if (!Array.isArray(rawRuns)) {
      res.status(400).json({ ok: false, error: 'Campo runs deve ser uma lista.' });
      return;
    }

    if (rawRuns.length > MAX_SYNC_BATCH) {
      res.status(400).json({ ok: false, error: `Limite de ${MAX_SYNC_BATCH} treinos por sincronização.` });
      return;
    }

    const sanitizedRuns: SanitizedOfflineRun[] = [];
    for (const item of rawRuns) {
      const clean = sanitizeOfflineRun(item);
      if (clean) sanitizedRuns.push(clean);
    }

    if (sanitizedRuns.length === 0) {
      res.json({ ok: true, syncedIds: [] });
      return;
    }

    const isPwa = typeof req.body?.is_pwa === 'boolean' ? req.body.is_pwa : false;
    const platform = parsePlatform(req.body?.platform);
    const appVersion = parseAppVersion(req.body?.app_version);

    if (!isDbConfigured()) {
      res.status(503).json({ ok: false, error: 'Banco de dados não configurado.' });
      return;
    }

    try {
      const dbReady = await initDatabase();
      if (!dbReady) {
        res.status(503).json({ ok: false, error: 'Banco de dados indisponível.' });
        return;
      }

      const pool = getPool();
      const client = await pool.connect();
      const syncedIds: string[] = [];

      try {
        await client.query('BEGIN');

        await client.query(
          `INSERT INTO app_installs (installation_id, is_pwa, platform, app_version, first_seen_at, last_seen_at, access_count)
           VALUES ($1, $2, $3, $4, NOW(), NOW(), 1)
           ON CONFLICT (installation_id) DO UPDATE SET
             last_seen_at = NOW()`,
          [installationId, isPwa, platform, appVersion]
        );

        for (const run of sanitizedRuns) {
          await client.query(
            `INSERT INTO offline_runs (
               installation_id, id, date, start_time, distance, time_seconds, pace_seconds,
               type, notes, elevation_gain, temperature, weather, avg_hr, max_hr,
               avg_cadence, max_cadence, avg_watts, gap_pace_seconds,
               laps, warmup, cooldown, shoe_id, plan_workout_id,
               strava_activity_id, strava_url, summary_polyline, source, updated_at
             ) VALUES (
               $1, $2, $3, $4, $5, $6, $7,
               $8, $9, $10, $11, $12, $13, $14,
               $15, $16, $17, $18,
               $19::jsonb, $20::jsonb, $21::jsonb, $22, $23,
               $24, $25, $26, $27, NOW()
             )
             ON CONFLICT (installation_id, id) DO UPDATE SET
               date = EXCLUDED.date,
               start_time = EXCLUDED.start_time,
               distance = EXCLUDED.distance,
               time_seconds = EXCLUDED.time_seconds,
               pace_seconds = EXCLUDED.pace_seconds,
               type = EXCLUDED.type,
               notes = EXCLUDED.notes,
               elevation_gain = EXCLUDED.elevation_gain,
               temperature = EXCLUDED.temperature,
               weather = EXCLUDED.weather,
               avg_hr = EXCLUDED.avg_hr,
               max_hr = EXCLUDED.max_hr,
               avg_cadence = EXCLUDED.avg_cadence,
               max_cadence = EXCLUDED.max_cadence,
               avg_watts = EXCLUDED.avg_watts,
               gap_pace_seconds = EXCLUDED.gap_pace_seconds,
               laps = EXCLUDED.laps,
               warmup = EXCLUDED.warmup,
               cooldown = EXCLUDED.cooldown,
               shoe_id = EXCLUDED.shoe_id,
               plan_workout_id = EXCLUDED.plan_workout_id,
               strava_activity_id = EXCLUDED.strava_activity_id,
               strava_url = EXCLUDED.strava_url,
               summary_polyline = EXCLUDED.summary_polyline,
               source = EXCLUDED.source,
               updated_at = NOW()`,
            [
              installationId,
              run.id,
              run.date,
              run.startTime,
              run.distance,
              run.timeSeconds,
              run.paceSeconds,
              run.type,
              run.notes,
              run.elevationGain,
              run.temperature,
              run.weather,
              run.avgHr,
              run.maxHr,
              run.avgCadence,
              run.maxCadence,
              run.avgWatts,
              run.gapPaceSeconds,
              run.laps ? JSON.stringify(run.laps) : null,
              run.warmup ? JSON.stringify(run.warmup) : null,
              run.cooldown ? JSON.stringify(run.cooldown) : null,
              run.shoeId,
              run.planWorkoutId,
              run.stravaActivityId,
              run.stravaUrl,
              run.summaryPolyline,
              run.source,
            ]
          );
          syncedIds.push(run.id);
        }

        await client.query('COMMIT');
      } catch (txErr) {
        await client.query('ROLLBACK');
        throw txErr;
      } finally {
        client.release();
      }

      res.json({ ok: true, syncedIds });
    } catch (err) {
      console.error('Offline runs sync failed:', err);
      res.status(500).json({ ok: false, error: 'Erro ao sincronizar treinos.' });
    }
  });

  // Delete a synced run belonging strictly to the caller's installation_id
  app.delete('/api/runs/sync/:id', async (req: Request, res: Response) => {
    if (!isSameOriginMutation(req)) {
      res.status(403).json({ ok: false, error: 'Origem não autorizada.' });
      return;
    }

    const installationId = parseInstallationId(
      req.headers['x-installation-id'] || req.body?.installation_id || req.query['installation_id']
    );
    const runId = typeof req.params['id'] === 'string' ? req.params['id'].trim() : '';

    if (!installationId || !RUN_ID_RE.test(runId)) {
      res.status(400).json({ ok: false, error: 'Parâmetros inválidos.' });
      return;
    }

    if (!isDbConfigured()) {
      res.status(503).json({ ok: false, error: 'Banco de dados não configurado.' });
      return;
    }

    try {
      const dbReady = await initDatabase();
      if (!dbReady) {
        res.status(503).json({ ok: false, error: 'Banco de dados indisponível.' });
        return;
      }

      await dbQuery(
        'DELETE FROM offline_runs WHERE installation_id = $1 AND id = $2',
        [installationId, runId]
      );

      res.json({ ok: true });
    } catch (err) {
      console.error('Failed to delete synced run:', err);
      res.status(500).json({ ok: false, error: 'Erro ao remover treino sincronizado.' });
    }
  });
}
