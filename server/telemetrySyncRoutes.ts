/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { Express, Request, Response } from 'express';
import { dbQuery, getPool, initDatabase, isDbConfigured } from './db.ts';
import { isAllowedRequestOrigin } from './oauthHelpers.ts';
import {
  findDuplicateRun,
  RUN_ID_RE,
  sanitizeRunRecord,
  type DeduplicationCandidate,
  type SanitizedRunRecord,
} from './runDeduplication.ts';
import { registerGeoSponsorsRoutes } from './geoSponsorsRoutes.ts';

const INSTALLATION_ID_RE = /^[a-zA-Z0-9-]{16,64}$/;
const APP_VERSION_RE = /^[0-9a-zA-Z._-]{1,24}$/;
const ALLOWED_PLATFORMS = new Set(['ios', 'android', 'desktop']);
const MAX_SYNC_BATCH = 200;

function isSameOriginMutation(req: Request): boolean {
  const secFetchSite = String(req.headers['sec-fetch-site'] || '').toLowerCase();
  if (secFetchSite === 'cross-site') return false;
  const originHeader = req.headers.origin;
  if (!originHeader || typeof originHeader !== 'string') return true;
  return isAllowedRequestOrigin(originHeader, req);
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

export function registerTelemetryAndSyncRoutes(app: Express): void {
  registerGeoSponsorsRoutes(app);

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

    const sanitizedRuns: SanitizedRunRecord[] = [];
    for (const item of rawRuns) {
      const clean = sanitizeRunRecord(item);
      if (clean) sanitizedRuns.push(clean);
    }

    if (sanitizedRuns.length === 0) {
      res.json({ ok: true, syncedIds: [], duplicates: [] });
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
      const duplicates: Array<{ id: string; existingId: string; message: string }> = [];

      try {
        await client.query('BEGIN');

        await client.query(
          `INSERT INTO app_installs (installation_id, is_pwa, platform, app_version, first_seen_at, last_seen_at, access_count)
           VALUES ($1, $2, $3, $4, NOW(), NOW(), 1)
           ON CONFLICT (installation_id) DO UPDATE SET
             last_seen_at = NOW()`,
          [installationId, isPwa, platform, appVersion]
        );

        const existingOfflineRes = await client.query<{
          id: string;
          date: string;
          start_time: string | null;
          distance: number;
          time_seconds: number;
          strava_activity_id: string | null;
        }>(
          `SELECT id, date, start_time, distance, time_seconds, strava_activity_id
             FROM offline_runs
            WHERE installation_id = $1`,
          [installationId]
        );

        const candidates: DeduplicationCandidate[] = existingOfflineRes.rows.map(r => ({
          id: r.id,
          date: r.date,
          startTime: r.start_time,
          distance: Number(r.distance),
          timeSeconds: Number(r.time_seconds),
          stravaActivityId: r.strava_activity_id,
        }));

        for (const run of sanitizedRuns) {
          const dup = findDuplicateRun(run, candidates);
          if (dup.isDuplicate && dup.existingRun) {
            // Enrich missing metadata on existing row instead of duplicating volume
            await client.query(
              `UPDATE offline_runs
                  SET elevation_gain = COALESCE(elevation_gain, $1),
                      avg_hr = COALESCE(avg_hr, $2),
                      max_hr = COALESCE(max_hr, $3),
                      avg_cadence = COALESCE(avg_cadence, $4),
                      max_cadence = COALESCE(max_cadence, $5),
                      avg_watts = COALESCE(avg_watts, $6),
                      gap_pace_seconds = COALESCE(gap_pace_seconds, $7),
                      summary_polyline = COALESCE(summary_polyline, $8),
                      strava_url = COALESCE(strava_url, $9),
                      strava_activity_id = COALESCE(strava_activity_id, $10),
                      notes = COALESCE(NULLIF(notes, ''), $11),
                      updated_at = NOW()
                WHERE installation_id = $12 AND id = $13`,
              [
                run.elevationGain,
                run.avgHr,
                run.maxHr,
                run.avgCadence,
                run.maxCadence,
                run.avgWatts,
                run.gapPaceSeconds,
                run.summaryPolyline,
                run.stravaUrl,
                run.stravaActivityId,
                run.notes,
                installationId,
                dup.existingRun.id,
              ]
            );
            duplicates.push({
              id: run.id,
              existingId: dup.existingRun.id,
              message: dup.message || 'Treino já cadastrado.',
            });
            syncedIds.push(run.id);
            continue;
          }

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
          candidates.push({
            id: run.id,
            date: run.date,
            startTime: run.startTime,
            distance: run.distance,
            timeSeconds: run.timeSeconds,
            stravaActivityId: run.stravaActivityId,
          });
          syncedIds.push(run.id);
        }

        await client.query('COMMIT');
      } catch (txErr) {
        await client.query('ROLLBACK');
        throw txErr;
      } finally {
        client.release();
      }

      res.json({ ok: true, syncedIds, duplicates });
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
