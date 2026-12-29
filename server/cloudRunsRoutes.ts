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

const RUN_ID_RE = /^[a-zA-Z0-9_.:-]{1,100}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const START_TIME_RE = /^\d{2}:\d{2}$/;
const ALLOWED_TYPES = new Set(['Treino', 'Leve', 'Longão', 'Intervalado', 'Ritmo', 'Prova', 'Trail']);
const ALLOWED_WEATHER = new Set(['Sol', 'Chuva', 'Vento']);
const ALLOWED_SOURCES = new Set(['manual', 'strava_file', 'strava_api', 'gps_live']);
const STRAVA_URL_RE = /^https:\/\/www\.strava\.com\/activities\/\d+$/;
const MAX_BATCH = 500;

function sanitizeRunPayload(raw: unknown): CloudRunPayload | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;

  const id = typeof r['id'] === 'string' ? r['id'].trim() : '';
  const date = typeof r['date'] === 'string' ? r['date'].trim() : '';
  const distance = Number(r['distance']);
  const timeSeconds = Number(r['timeSeconds']);
  const paceSeconds = Number(r['paceSeconds']);

  if (!RUN_ID_RE.test(id) || !DATE_RE.test(date)) return null;
  if (!Number.isFinite(distance) || distance <= 0 || distance > 500) return null;
  if (!Number.isFinite(timeSeconds) || timeSeconds <= 0 || timeSeconds > 604800) return null;

  const safePace =
    Number.isFinite(paceSeconds) && paceSeconds > 0 && paceSeconds < 7200
      ? paceSeconds
      : timeSeconds / distance;

  const rawType = typeof r['type'] === 'string' ? r['type'] : 'Treino';
  const type = ALLOWED_TYPES.has(rawType) ? rawType : 'Treino';

  const startTimeRaw = typeof r['startTime'] === 'string' ? r['startTime'].trim() : '';
  const startTime = START_TIME_RE.test(startTimeRaw) ? startTimeRaw : null;

  const notes =
    typeof r['notes'] === 'string' && r['notes'].trim() ? r['notes'].trim().slice(0, 1000) : null;

  const numOrNull = (val: unknown, min: number, max: number, roundInt = false): number | null => {
    if (val === null || val === undefined || val === '') return null;
    const n = Number(val);
    if (!Number.isFinite(n) || n < min || n > max) return null;
    return roundInt ? Math.round(n) : n;
  };

  const weatherRaw = typeof r['weather'] === 'string' ? r['weather'] : '';
  const weather = ALLOWED_WEATHER.has(weatherRaw) ? weatherRaw : null;

  const sourceRaw = typeof r['source'] === 'string' ? r['source'] : '';
  const source = ALLOWED_SOURCES.has(sourceRaw) ? sourceRaw : null;

  const stravaUrlRaw = typeof r['stravaUrl'] === 'string' ? r['stravaUrl'].trim() : '';
  const stravaUrl = STRAVA_URL_RE.test(stravaUrlRaw) ? stravaUrlRaw : null;

  const stravaActivityId =
    typeof r['stravaActivityId'] === 'string' && /^\d{1,40}$/.test(r['stravaActivityId'].trim())
      ? r['stravaActivityId'].trim()
      : null;

  const shoeId =
    typeof r['shoeId'] === 'string' && r['shoeId'].trim() ? r['shoeId'].trim().slice(0, 100) : null;
  const planWorkoutId =
    typeof r['planWorkoutId'] === 'string' && r['planWorkoutId'].trim()
      ? r['planWorkoutId'].trim().slice(0, 100)
      : null;
  const summaryPolyline =
    typeof r['summaryPolyline'] === 'string' && r['summaryPolyline'].length > 0
      ? r['summaryPolyline'].slice(0, 10000)
      : null;

  return {
    id,
    date,
    startTime,
    distance: Math.round(distance * 1000) / 1000,
    timeSeconds: Math.round(timeSeconds),
    paceSeconds: Math.round(safePace * 100) / 100,
    type,
    notes,
    elevationGain: numOrNull(r['elevationGain'], 0, 20000, true),
    temperature: numOrNull(r['temperature'], -30, 65, false),
    weather,
    avgHr: numOrNull(r['avgHr'], 40, 240, true),
    maxHr: numOrNull(r['maxHr'], 40, 250, true),
    avgCadence: numOrNull(r['avgCadence'], 60, 260, true),
    maxCadence: numOrNull(r['maxCadence'], 60, 280, true),
    avgWatts: numOrNull(r['avgWatts'], 20, 1500, true),
    gapPaceSeconds: numOrNull(r['gapPaceSeconds'], 120, 3600, false),
    laps: Array.isArray(r['laps']) ? r['laps'].slice(0, 200) : null,
    warmup: r['warmup'] && typeof r['warmup'] === 'object' ? r['warmup'] : null,
    cooldown: r['cooldown'] && typeof r['cooldown'] === 'object' ? r['cooldown'] : null,
    shoeId,
    planWorkoutId,
    stravaActivityId,
    stravaUrl,
    summaryPolyline,
    source,
  };
}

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
        const clean = sanitizeRunPayload(item);
        if (clean) sanitized.push(clean);
      }

      const uid = req.user!.uid;
      const email = req.user!.email ?? null;
      const name = typeof req.user!.name === 'string' ? req.user!.name : null;
      const picture = typeof req.user!.picture === 'string' ? req.user!.picture : null;

      const user = await getOrCreateFirebaseUser(uid, email, name, picture);
      const savedCount = await upsertCloudRunsForUser(user.id, sanitized);
      const runs = await getCloudRunsForFirebaseUid(uid);
      res.json({ savedCount, runs });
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
      res.json({ ok: true });
    } catch (error) {
      console.error('Failed to delete cloud run:', error);
      const message = error instanceof Error ? error.message : 'Erro ao excluir corrida na nuvem.';
      res.status(500).json({ error: message });
    }
  });
}
