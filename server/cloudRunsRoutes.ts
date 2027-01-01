/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { Express, Response } from 'express';
import { requireAuth, type AuthRequest } from '../src/middleware/auth.ts';
import {
  deleteCloudRunForUser,
  getCloudRunsForFirebaseUid,
  getOrCreateFirebaseUser,
  upsertCloudRunsForUser,
  type CloudRunPayload,
} from '../src/db/users.ts';
import { dbQuery } from './db.ts';
import {
  findDuplicateRun,
  RUN_ID_RE,
  sanitizeRunRecord,
  type DeduplicationCandidate,
} from './runDeduplication.ts';
import { recalculateUserShoesKm } from './sportsRoutes.ts';

const MAX_BATCH = 500;

export function registerCloudRunsRoutes(app: Express): void {
  app.get('/api/auth/me', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const uid = req.user!.uid;
      const email = req.user!.email ?? null;
      const name = typeof req.user!.name === 'string' ? req.user!.name : null;
      const picture = typeof req.user!.picture === 'string' ? req.user!.picture : null;

      const user = await getOrCreateFirebaseUser(uid, email, name, picture);
      res.json({
        user: {
          id: user.id,
          uid: user.uid,
          email: user.email,
          name: user.name,
          profilePicture: user.profilePicture,
        },
      });
    } catch (error) {
      console.error('Failed to sync authenticated user:', error);
      const message = error instanceof Error ? error.message : 'Erro ao carregar conta.';
      res.status(500).json({ error: message });
    }
  });

  app.get('/api/cloud-runs', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const uid = req.user!.uid;
      const email = req.user!.email ?? null;
      const name = typeof req.user!.name === 'string' ? req.user!.name : null;
      const picture = typeof req.user!.picture === 'string' ? req.user!.picture : null;

      await getOrCreateFirebaseUser(uid, email, name, picture);
      const runs = await getCloudRunsForFirebaseUid(uid);
      res.json({ runs });
    } catch (error) {
      console.error('Failed to fetch cloud runs:', error);
      const message = error instanceof Error ? error.message : 'Erro ao carregar corridas na nuvem.';
      res.status(500).json({ error: message });
    }
  });

  app.put('/api/cloud-runs', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const rawRuns = Array.isArray(req.body?.runs) ? req.body.runs : null;
      if (!rawRuns) {
        res.status(400).json({ error: 'Lista de corridas inválida.' });
        return;
      }

      const sanitized: CloudRunPayload[] = [];
      for (const item of rawRuns.slice(0, MAX_BATCH)) {
        const clean = sanitizeRunRecord(item);
        if (clean) sanitized.push(clean);
      }

      const uid = req.user!.uid;
      const email = req.user!.email ?? null;
      const name = typeof req.user!.name === 'string' ? req.user!.name : null;
      const picture = typeof req.user!.picture === 'string' ? req.user!.picture : null;

      const user = await getOrCreateFirebaseUser(uid, email, name, picture);

      // Load existing cloud_runs and Strava runs for centralized ±5 min UTC / ±10% distance deduplication
      const existingRes = await dbQuery<{
        id: string;
        date: string;
        start_time: string | null;
        distance: number;
        time_seconds: number;
        strava_activity_id: string | null;
        origin_table: 'cloud_runs' | 'runs';
      }>(
        `SELECT id, date, start_time, distance, time_seconds, strava_activity_id, 'cloud_runs'::text AS origin_table
           FROM cloud_runs
          WHERE user_id = $1
         UNION ALL
         SELECT id, date, start_time, distance_km AS distance, time_seconds, strava_activity_id::text AS strava_activity_id, 'runs'::text AS origin_table
           FROM runs
          WHERE user_id = $1`,
        [user.id]
      );

      const poolCandidates: Array<DeduplicationCandidate & { originTable?: 'cloud_runs' | 'runs' }> =
        existingRes.rows.map(r => ({
          id: r.id,
          date: r.date,
          startTime: r.start_time,
          distance: Number(r.distance),
          timeSeconds: Number(r.time_seconds),
          stravaActivityId: r.strava_activity_id,
          originTable: r.origin_table,
        }));

      const toInsertOrUpdate: CloudRunPayload[] = [];
      const duplicates: Array<{ id: string; existingId: string; message: string }> = [];

      for (const run of sanitized) {
        const dup = findDuplicateRun(run, poolCandidates);
        if (dup.isDuplicate && dup.existingRun) {
          duplicates.push({
            id: run.id,
            existingId: dup.existingRun.id,
            message: dup.message || 'Treino já cadastrado.',
          });
          // Enrich missing telemetry metadata on existing cloud_runs row if applicable
          const matched = dup.existingRun as { id: string; originTable?: 'cloud_runs' | 'runs' };
          if (matched.originTable === 'cloud_runs') {
            await dbQuery(
              `UPDATE cloud_runs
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
                WHERE user_id = $12 AND id = $13`,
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
                user.id,
                matched.id,
              ]
            );
          }
          continue;
        }
        toInsertOrUpdate.push(run);
        poolCandidates.push({
          id: run.id,
          date: run.date,
          startTime: run.startTime,
          distance: run.distance,
          timeSeconds: run.timeSeconds,
          stravaActivityId: run.stravaActivityId,
          originTable: 'cloud_runs',
        });
      }

      const savedCount = await upsertCloudRunsForUser(user.id, toInsertOrUpdate);
      await recalculateUserShoesKm(user.id);
      const runs = await getCloudRunsForFirebaseUid(uid);
      res.json({ savedCount, runs, duplicates });
    } catch (error) {
      console.error('Failed to save cloud runs:', error);
      const message = error instanceof Error ? error.message : 'Erro ao sincronizar corridas.';
      res.status(500).json({ error: message });
    }
  });

  app.delete('/api/cloud-runs/:id', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const runId = typeof req.params['id'] === 'string' ? req.params['id'].trim() : '';
      if (!RUN_ID_RE.test(runId)) {
        res.status(400).json({ error: 'Identificador de corrida inválido.' });
        return;
      }

      const uid = req.user!.uid;
      const email = req.user!.email ?? null;
      const user = await getOrCreateFirebaseUser(uid, email);
      await deleteCloudRunForUser(user.id, runId);
      await recalculateUserShoesKm(user.id);
      res.json({ ok: true });
    } catch (error) {
      console.error('Failed to delete cloud run:', error);
      const message = error instanceof Error ? error.message : 'Erro ao excluir corrida na nuvem.';
      res.status(500).json({ error: message });
    }
  });
}
