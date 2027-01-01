/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { Express, Request, Response } from 'express';
import { dbQuery, isDbConfigured } from './db.ts';
import { isAllowedRequestOrigin } from './oauthHelpers.ts';
import { requireSessionUser, type SessionAuthRequest } from './sessionAuth.ts';

type Modality = 'run' | 'trail';
type ShoeCategory = 'Rodagem' | 'Prova' | 'Trilha' | 'Pista';

const ALLOWED_SHOE_CATEGORIES = new Set<ShoeCategory>(['Rodagem', 'Prova', 'Trilha', 'Pista']);
const SAFE_RUN_ID_RE = /^[a-zA-Z0-9_.:-]{1,128}$/;
const MAX_STREAM_POINTS = 25_000;

function isTrustedMutation(req: Request): boolean {
  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    return true;
  }
  if (req.headers['x-requested-with'] === 'XMLHttpRequest') {
    return true;
  }
  return isAllowedRequestOrigin(req.headers.origin, req);
}

function normalizeModality(raw: unknown): Modality {
  return String(raw || '').toLowerCase() === 'trail' ? 'trail' : 'run';
}

function parseOptionalNumber(raw: unknown, min: number, max: number): number | null {
  if (raw === undefined || raw === null || raw === '') return null;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < min || n > max) return null;
  return n;
}

function parseOptionalInt(raw: unknown, min: number, max: number): number | null {
  const n = parseOptionalNumber(raw, min, max);
  return n === null ? null : Math.round(n);
}

function sanitizeZoneText(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim().slice(0, 40);
  return trimmed || null;
}

/**
 * Parses pace strings like "4:45", "4:45/km", "4:45-5:05" into average seconds per km.
 */
function parsePaceStringToSeconds(raw: string | null | undefined): number | null {
  if (!raw || typeof raw !== 'string') return null;
  const matches = Array.from(raw.matchAll(/(\d{1,2}):([0-5]\d)/g));
  if (matches.length === 0) return null;
  const values = matches
    .map((m) => Number(m[1]) * 60 + Number(m[2]))
    .filter((sec) => Number.isFinite(sec) && sec >= 120 && sec <= 1500);
  if (values.length === 0) return null;
  const avg = values.reduce((a, b) => a + b, 0) / values.length;
  return Math.round(avg);
}

/**
 * Calculates workout compliance score (0–100%) comparing prescribed target vs realized run.
 * - Distance accuracy carries 65% weight (or 100% if no target pace provided).
 * - Pace accuracy carries 35% weight when target pace is specified.
 */
export function calculateComplianceScorePct(params: {
  targetDistanceKm: number | null;
  targetPace: string | null;
  actualDistanceKm: number;
  actualPaceSeconds: number;
}): number {
  const { targetDistanceKm, targetPace, actualDistanceKm, actualPaceSeconds } = params;
  const scores: Array<{ weight: number; value: number }> = [];

  if (typeof targetDistanceKm === 'number' && targetDistanceKm > 0 && actualDistanceKm > 0) {
    const distDiffRatio = Math.abs(actualDistanceKm - targetDistanceKm) / targetDistanceKm;
    // Within 5% gets 100; degrades smoothly to 0 at >= 55% error
    const distScore =
      distDiffRatio <= 0.05
        ? 100
        : Math.max(0, Math.round(100 - ((distDiffRatio - 0.05) / 0.5) * 100));
    scores.push({ weight: 0.65, value: distScore });
  }

  const targetPaceSec = parsePaceStringToSeconds(targetPace);
  if (targetPaceSec && targetPaceSec > 0 && actualPaceSeconds > 0) {
    const paceDiffRatio = Math.abs(actualPaceSeconds - targetPaceSec) / targetPaceSec;
    // Within 4% pace tolerance gets 100; degrades smoothly to 0 at >= 34% error
    const paceScore =
      paceDiffRatio <= 0.04
        ? 100
        : Math.max(0, Math.round(100 - ((paceDiffRatio - 0.04) / 0.3) * 100));
    scores.push({ weight: 0.35, value: paceScore });
  }

  if (scores.length === 0) {
    return actualDistanceKm > 0 ? 100 : 0;
  }

  const totalWeight = scores.reduce((sum, s) => sum + s.weight, 0);
  const weighted = scores.reduce((sum, s) => sum + s.value * s.weight, 0) / totalWeight;
  return Math.max(0, Math.min(100, Math.round(weighted)));
}

/**
 * Estimates running Training Stress Score (rTSS) from duration, pace/HR, and optional threshold pace.
 */
export function estimateRunTss(params: {
  timeSeconds: number;
  paceSeconds: number;
  thresholdPaceSeconds?: number | null;
  avgHr?: number | null;
  maxHr?: number | null;
}): number {
  const durationHours = Math.max(0, params.timeSeconds) / 3600;
  if (durationHours <= 0) return 0;

  let intensityFactor = 0.78;
  if (
    typeof params.thresholdPaceSeconds === 'number' &&
    params.thresholdPaceSeconds > 120 &&
    params.paceSeconds > 120
  ) {
    intensityFactor = Math.max(0.5, Math.min(1.35, params.thresholdPaceSeconds / params.paceSeconds));
  } else if (
    typeof params.avgHr === 'number' &&
    params.avgHr > 80 &&
    typeof params.maxHr === 'number' &&
    params.maxHr > 120
  ) {
    intensityFactor = Math.max(0.5, Math.min(1.25, params.avgHr / (params.maxHr * 0.88)));
  }

  return Math.round(durationHours * intensityFactor * intensityFactor * 100 * 10) / 10;
}

/**
 * Recalculates current_km for all shoes owned by userId by summing linked distances from both
 * `runs` (integer shoe_id) and `cloud_runs` (text shoe_id matching integer id as string),
 * avoiding double-counting runs that exist in both tables with the same id.
 */
export async function recalculateUserShoesKm(userId: string): Promise<void> {
  if (!isDbConfigured() || !userId) return;
  try {
    await dbQuery(
      `UPDATE shoes s
       SET current_km = COALESCE((
         SELECT ROUND(SUM(combined.dist)::numeric, 2)::real
         FROM (
           SELECT r.id, r.distance_km::double precision AS dist
           FROM runs r
           WHERE r.user_id = $1 AND r.shoe_id = s.id
           UNION
           SELECT cr.id, cr.distance::double precision AS dist
           FROM cloud_runs cr
           WHERE cr.user_id = $1 AND cr.shoe_id = s.id::text
             AND NOT EXISTS (
               SELECT 1 FROM runs r2 WHERE r2.user_id = $1 AND r2.id = cr.id
             )
         ) AS combined
       ), 0)
       WHERE s.user_id = $1`,
      [userId]
    );
  } catch (err) {
    console.error('[Sports] Failed to recalculate shoe mileage:', err);
  }
}

function sanitizeNumberArray(raw: unknown, min: number, max: number): number[] | null {
  if (!Array.isArray(raw)) return null;
  const out: number[] = [];
  const limit = Math.min(raw.length, MAX_STREAM_POINTS);
  for (let i = 0; i < limit; i++) {
    const v = Number(raw[i]);
    if (Number.isFinite(v) && v >= min && v <= max) {
      out.push(Math.round(v * 100) / 100);
    }
  }
  return out;
}

function sanitizeLatLngArray(raw: unknown): Array<[number, number]> | null {
  if (!Array.isArray(raw)) return null;
  const out: Array<[number, number]> = [];
  const limit = Math.min(raw.length, MAX_STREAM_POINTS);
  for (let i = 0; i < limit; i++) {
    const item = raw[i];
    if (Array.isArray(item) && item.length >= 2) {
      const lat = Number(item[0]);
      const lng = Number(item[1]);
      if (
        Number.isFinite(lat) &&
        Number.isFinite(lng) &&
        lat >= -90 &&
        lat <= 90 &&
        lng >= -180 &&
        lng <= 180
      ) {
        out.push([Math.round(lat * 1e6) / 1e6, Math.round(lng * 1e6) / 1e6]);
      }
    }
  }
  return out;
}

export function registerSportsRoutes(app: Express): void {
  // ---------------- 1. BIOMETRICS ----------------

  // GET /api/athlete/biometrics - Fetch user's physiological history
  app.get('/api/athlete/biometrics', requireSessionUser, async (req: SessionAuthRequest, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!isDbConfigured()) {
      return res.json({ latest: null, history: [] });
    }
    const userId = req.sessionUser!.id;
    const rawLimit = parseOptionalInt(req.query['limit'], 1, 100) ?? 30;
    try {
      const rows = await dbQuery<{
        id: number;
        user_id: string;
        weight_kg: number | null;
        body_fat_pct: number | null;
        resting_hr: number | null;
        max_hr: number | null;
        vo2_max_est: number | null;
        recorded_at: string;
      }>(
        `SELECT id, user_id, weight_kg, body_fat_pct, resting_hr, max_hr, vo2_max_est, recorded_at
         FROM athlete_biometrics
         WHERE user_id = $1
         ORDER BY recorded_at DESC
         LIMIT $2`,
        [userId, rawLimit]
      );
      const history = rows.rows.map((r) => ({
        id: r.id,
        userId: r.user_id,
        weightKg: r.weight_kg,
        bodyFatPct: r.body_fat_pct,
        restingHr: r.resting_hr,
        maxHr: r.max_hr,
        vo2MaxEst: r.vo2_max_est,
        recordedAt: r.recorded_at,
      }));
      return res.json({ latest: history[0] ?? null, history });
    } catch {
      return res.status(500).json({ error: 'Não foi possível carregar os dados biométricos.' });
    }
  });

  // POST /api/athlete/biometrics - Record a new physiological measurement
  app.post('/api/athlete/biometrics', requireSessionUser, async (req: SessionAuthRequest, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!isDbConfigured()) {
      return res.status(503).json({ error: 'Banco de dados indisponível.' });
    }
    if (!isTrustedMutation(req)) {
      return res.status(403).json({ error: 'Origem da requisição não autorizada.' });
    }

    const userId = req.sessionUser!.id;
    const body = (req.body || {}) as Record<string, unknown>;
    const weightKg = parseOptionalNumber(body['weightKg'] ?? body['weight_kg'], 25, 300);
    const bodyFatPct = parseOptionalNumber(body['bodyFatPct'] ?? body['body_fat_pct'], 2, 70);
    const restingHr = parseOptionalInt(body['restingHr'] ?? body['resting_hr'], 30, 140);
    const maxHr = parseOptionalInt(body['maxHr'] ?? body['max_hr'], 110, 235);
    const vo2MaxEst = parseOptionalNumber(body['vo2MaxEst'] ?? body['vo2_max_est'], 15, 95);

    if (
      weightKg === null &&
      bodyFatPct === null &&
      restingHr === null &&
      maxHr === null &&
      vo2MaxEst === null
    ) {
      return res.status(400).json({ error: 'Informe ao menos um indicador biométrico válido.' });
    }

    try {
      const inserted = await dbQuery<{
        id: number;
        user_id: string;
        weight_kg: number | null;
        body_fat_pct: number | null;
        resting_hr: number | null;
        max_hr: number | null;
        vo2_max_est: number | null;
        recorded_at: string;
      }>(
        `INSERT INTO athlete_biometrics (user_id, weight_kg, body_fat_pct, resting_hr, max_hr, vo2_max_est)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING id, user_id, weight_kg, body_fat_pct, resting_hr, max_hr, vo2_max_est, recorded_at`,
        [userId, weightKg, bodyFatPct, restingHr, maxHr, vo2MaxEst]
      );
      const r = inserted.rows[0];
      return res.status(201).json({
        success: true,
        biometrics: {
          id: r.id,
          userId: r.user_id,
          weightKg: r.weight_kg,
          bodyFatPct: r.body_fat_pct,
          restingHr: r.resting_hr,
          maxHr: r.max_hr,
          vo2MaxEst: r.vo2_max_est,
          recordedAt: r.recorded_at,
        },
      });
    } catch {
      return res.status(500).json({ error: 'Não foi possível salvar os dados biométricos.' });
    }
  });

  // ---------------- 2. ATHLETE ZONES (RUN & TRAIL) ----------------

  // GET /api/athlete/zones?modality=run|trail
  app.get('/api/athlete/zones', requireSessionUser, async (req: SessionAuthRequest, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!isDbConfigured()) {
      return res.json({ zones: null, all: [] });
    }
    const userId = req.sessionUser!.id;
    const rawModality = typeof req.query['modality'] === 'string' ? req.query['modality'].trim() : '';

    try {
      const rows = rawModality
        ? await dbQuery<{
            id: number;
            user_id: string;
            modality: Modality;
            z1_hr: string | null;
            z2_hr: string | null;
            z3_hr: string | null;
            z4_hr: string | null;
            z5_hr: string | null;
            z1_pace: string | null;
            z2_pace: string | null;
            z3_pace: string | null;
            z4_pace: string | null;
            z5_pace: string | null;
            threshold_pace_seconds: number | null;
            updated_at: string;
          }>(
            `SELECT * FROM athlete_zones WHERE user_id = $1 AND modality = $2 LIMIT 1`,
            [userId, normalizeModality(rawModality)]
          )
        : await dbQuery<{
            id: number;
            user_id: string;
            modality: Modality;
            z1_hr: string | null;
            z2_hr: string | null;
            z3_hr: string | null;
            z4_hr: string | null;
            z5_hr: string | null;
            z1_pace: string | null;
            z2_pace: string | null;
            z3_pace: string | null;
            z4_pace: string | null;
            z5_pace: string | null;
            threshold_pace_seconds: number | null;
            updated_at: string;
          }>(`SELECT * FROM athlete_zones WHERE user_id = $1 ORDER BY modality ASC`, [userId]);

      const mapped = rows.rows.map((r) => ({
        id: r.id,
        userId: r.user_id,
        modality: r.modality,
        z1Hr: r.z1_hr,
        z2Hr: r.z2_hr,
        z3Hr: r.z3_hr,
        z4Hr: r.z4_hr,
        z5Hr: r.z5_hr,
        z1Pace: r.z1_pace,
        z2Pace: r.z2_pace,
        z3Pace: r.z3_pace,
        z4Pace: r.z4_pace,
        z5Pace: r.z5_pace,
        thresholdPaceSeconds: r.threshold_pace_seconds,
        updatedAt: r.updated_at,
      }));

      return res.json({
        zones: rawModality ? mapped[0] ?? null : mapped.find((z) => z.modality === 'run') ?? mapped[0] ?? null,
        all: mapped,
      });
    } catch {
      return res.status(500).json({ error: 'Não foi possível carregar as zonas de treino.' });
    }
  });

  // PUT /api/athlete/zones - Upsert HR & Pace zones independently per modality ('run' | 'trail')
  app.put('/api/athlete/zones', requireSessionUser, async (req: SessionAuthRequest, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!isDbConfigured()) {
      return res.status(503).json({ error: 'Banco de dados indisponível.' });
    }
    if (!isTrustedMutation(req)) {
      return res.status(403).json({ error: 'Origem da requisição não autorizada.' });
    }

    const userId = req.sessionUser!.id;
    const body = (req.body || {}) as Record<string, unknown>;
    const modality = normalizeModality(body['modality']);

    const z1Hr = sanitizeZoneText(body['z1Hr'] ?? body['z1_hr']);
    const z2Hr = sanitizeZoneText(body['z2Hr'] ?? body['z2_hr']);
    const z3Hr = sanitizeZoneText(body['z3Hr'] ?? body['z3_hr']);
    const z4Hr = sanitizeZoneText(body['z4Hr'] ?? body['z4_hr']);
    const z5Hr = sanitizeZoneText(body['z5Hr'] ?? body['z5_hr']);
    const z1Pace = sanitizeZoneText(body['z1Pace'] ?? body['z1_pace']);
    const z2Pace = sanitizeZoneText(body['z2Pace'] ?? body['z2_pace']);
    const z3Pace = sanitizeZoneText(body['z3Pace'] ?? body['z3_pace']);
    const z4Pace = sanitizeZoneText(body['z4Pace'] ?? body['z4_pace']);
    const z5Pace = sanitizeZoneText(body['z5Pace'] ?? body['z5_pace']);
    const thresholdPaceSeconds = parseOptionalInt(
      body['thresholdPaceSeconds'] ?? body['threshold_pace_seconds'],
      120,
      1500
    );

    try {
      const upserted = await dbQuery<{
        id: number;
        user_id: string;
        modality: Modality;
        z1_hr: string | null;
        z2_hr: string | null;
        z3_hr: string | null;
        z4_hr: string | null;
        z5_hr: string | null;
        z1_pace: string | null;
        z2_pace: string | null;
        z3_pace: string | null;
        z4_pace: string | null;
        z5_pace: string | null;
        threshold_pace_seconds: number | null;
        updated_at: string;
      }>(
        `INSERT INTO athlete_zones (
           user_id, modality,
           z1_hr, z2_hr, z3_hr, z4_hr, z5_hr,
           z1_pace, z2_pace, z3_pace, z4_pace, z5_pace,
           threshold_pace_seconds, updated_at
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, NOW())
         ON CONFLICT (user_id, modality)
         DO UPDATE SET
           z1_hr = COALESCE(EXCLUDED.z1_hr, athlete_zones.z1_hr),
           z2_hr = COALESCE(EXCLUDED.z2_hr, athlete_zones.z2_hr),
           z3_hr = COALESCE(EXCLUDED.z3_hr, athlete_zones.z3_hr),
           z4_hr = COALESCE(EXCLUDED.z4_hr, athlete_zones.z4_hr),
           z5_hr = COALESCE(EXCLUDED.z5_hr, athlete_zones.z5_hr),
           z1_pace = COALESCE(EXCLUDED.z1_pace, athlete_zones.z1_pace),
           z2_pace = COALESCE(EXCLUDED.z2_pace, athlete_zones.z2_pace),
           z3_pace = COALESCE(EXCLUDED.z3_pace, athlete_zones.z3_pace),
           z4_pace = COALESCE(EXCLUDED.z4_pace, athlete_zones.z4_pace),
           z5_pace = COALESCE(EXCLUDED.z5_pace, athlete_zones.z5_pace),
           threshold_pace_seconds = COALESCE(EXCLUDED.threshold_pace_seconds, athlete_zones.threshold_pace_seconds),
           updated_at = NOW()
         RETURNING *`,
        [
          userId,
          modality,
          z1Hr,
          z2Hr,
          z3Hr,
          z4Hr,
          z5Hr,
          z1Pace,
          z2Pace,
          z3Pace,
          z4Pace,
          z5Pace,
          thresholdPaceSeconds,
        ]
      );
      const r = upserted.rows[0];
      return res.json({
        success: true,
        zones: {
          id: r.id,
          userId: r.user_id,
          modality: r.modality,
          z1Hr: r.z1_hr,
          z2Hr: r.z2_hr,
          z3Hr: r.z3_hr,
          z4Hr: r.z4_hr,
          z5Hr: r.z5_hr,
          z1Pace: r.z1_pace,
          z2Pace: r.z2_pace,
          z3Pace: r.z3_pace,
          z4Pace: r.z4_pace,
          z5Pace: r.z5_pace,
          thresholdPaceSeconds: r.threshold_pace_seconds,
          updatedAt: r.updated_at,
        },
      });
    } catch {
      return res.status(500).json({ error: 'Não foi possível atualizar as zonas de treino.' });
    }
  });

  // ---------------- 3. SHOES CRUD + AUTOMATIC KM RECALCULATION ----------------

  // GET /api/shoes - List user's shoes with recalculated current_km
  app.get('/api/shoes', requireSessionUser, async (req: SessionAuthRequest, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!isDbConfigured()) {
      return res.json({ shoes: [] });
    }
    const userId = req.sessionUser!.id;
    try {
      await recalculateUserShoesKm(userId);
      const rows = await dbQuery<{
        id: number;
        user_id: string;
        brand: string;
        model: string;
        max_km: number;
        current_km: number;
        category: ShoeCategory;
        is_active: boolean;
        created_at: string;
      }>(
        `SELECT id, user_id, brand, model, max_km, current_km, category, is_active, created_at
         FROM shoes
         WHERE user_id = $1
         ORDER BY is_active DESC, created_at DESC`,
        [userId]
      );
      return res.json({
        shoes: rows.rows.map((s) => ({
          id: s.id,
          userId: s.user_id,
          brand: s.brand,
          model: s.model,
          maxKm: Number(s.max_km) || 600,
          currentKm: Number(s.current_km) || 0,
          category: s.category,
          isActive: Boolean(s.is_active),
          createdAt: s.created_at,
        })),
      });
    } catch {
      return res.status(500).json({ error: 'Não foi possível carregar seus tênis.' });
    }
  });

  // POST /api/shoes - Create a shoe
  app.post('/api/shoes', requireSessionUser, async (req: SessionAuthRequest, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!isDbConfigured()) {
      return res.status(503).json({ error: 'Banco de dados indisponível.' });
    }
    if (!isTrustedMutation(req)) {
      return res.status(403).json({ error: 'Origem da requisição não autorizada.' });
    }

    const userId = req.sessionUser!.id;
    const body = (req.body || {}) as Record<string, unknown>;
    const brand = typeof body['brand'] === 'string' ? body['brand'].trim().slice(0, 80) : '';
    const model =
      typeof body['model'] === 'string'
        ? body['model'].trim().slice(0, 120)
        : typeof body['name'] === 'string'
          ? body['name'].trim().slice(0, 120)
          : '';
    const maxKm = parseOptionalNumber(body['maxKm'] ?? body['max_km'], 50, 5000) ?? 600;
    const currentKm = parseOptionalNumber(body['currentKm'] ?? body['current_km'], 0, 10000) ?? 0;
    const rawCat = typeof body['category'] === 'string' ? body['category'].trim() : 'Rodagem';
    const category: ShoeCategory = ALLOWED_SHOE_CATEGORIES.has(rawCat as ShoeCategory)
      ? (rawCat as ShoeCategory)
      : 'Rodagem';
    const isActive =
      typeof body['isActive'] === 'boolean'
        ? body['isActive']
        : typeof body['is_active'] === 'boolean'
          ? body['is_active']
          : true;

    if (!brand || !model) {
      return res.status(400).json({ error: 'Informe a marca e o modelo do tênis.' });
    }

    try {
      const inserted = await dbQuery<{
        id: number;
        user_id: string;
        brand: string;
        model: string;
        max_km: number;
        current_km: number;
        category: ShoeCategory;
        is_active: boolean;
        created_at: string;
      }>(
        `INSERT INTO shoes (user_id, brand, model, max_km, current_km, category, is_active)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING id, user_id, brand, model, max_km, current_km, category, is_active, created_at`,
        [userId, brand, model, maxKm, currentKm, category, isActive]
      );
      const s = inserted.rows[0];
      return res.status(201).json({
        success: true,
        shoe: {
          id: s.id,
          userId: s.user_id,
          brand: s.brand,
          model: s.model,
          maxKm: Number(s.max_km),
          currentKm: Number(s.current_km),
          category: s.category,
          isActive: Boolean(s.is_active),
          createdAt: s.created_at,
        },
      });
    } catch {
      return res.status(500).json({ error: 'Não foi possível cadastrar o tênis.' });
    }
  });

  // PATCH /api/shoes/:id - Update a shoe or link a runId and recalculate mileage
  app.patch('/api/shoes/:id', requireSessionUser, async (req: SessionAuthRequest, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!isDbConfigured()) {
      return res.status(503).json({ error: 'Banco de dados indisponível.' });
    }
    if (!isTrustedMutation(req)) {
      return res.status(403).json({ error: 'Origem da requisição não autorizada.' });
    }

    const userId = req.sessionUser!.id;
    const shoeId = parseOptionalInt(req.params['id'], 1, 2_147_483_647);
    if (!shoeId) {
      return res.status(400).json({ error: 'Identificador de tênis inválido.' });
    }

    const body = (req.body || {}) as Record<string, unknown>;
    const brand = typeof body['brand'] === 'string' && body['brand'].trim() ? body['brand'].trim().slice(0, 80) : null;
    const model =
      typeof body['model'] === 'string' && body['model'].trim()
        ? body['model'].trim().slice(0, 120)
        : typeof body['name'] === 'string' && body['name'].trim()
          ? body['name'].trim().slice(0, 120)
          : null;
    const maxKm = parseOptionalNumber(body['maxKm'] ?? body['max_km'], 50, 5000);
    const currentKm = parseOptionalNumber(body['currentKm'] ?? body['current_km'], 0, 10000);
    const rawCat = typeof body['category'] === 'string' ? body['category'].trim() : '';
    const category = ALLOWED_SHOE_CATEGORIES.has(rawCat as ShoeCategory)
      ? (rawCat as ShoeCategory)
      : null;
    const isActive =
      typeof body['isActive'] === 'boolean'
        ? body['isActive']
        : typeof body['is_active'] === 'boolean'
          ? body['is_active']
          : null;
    const linkRunId =
      typeof body['linkRunId'] === 'string' && SAFE_RUN_ID_RE.test(body['linkRunId'].trim())
        ? body['linkRunId'].trim()
        : null;

    try {
      const updated = await dbQuery<{
        id: number;
        user_id: string;
        brand: string;
        model: string;
        max_km: number;
        current_km: number;
        category: ShoeCategory;
        is_active: boolean;
        created_at: string;
      }>(
        `UPDATE shoes
         SET
           brand = COALESCE($1, brand),
           model = COALESCE($2, model),
           max_km = COALESCE($3, max_km),
           current_km = COALESCE($4, current_km),
           category = COALESCE($5, category),
           is_active = COALESCE($6, is_active)
         WHERE id = $7 AND user_id = $8
         RETURNING id, user_id, brand, model, max_km, current_km, category, is_active, created_at`,
        [brand, model, maxKm, currentKm, category, isActive, shoeId, userId]
      );

      if (updated.rows.length === 0) {
        return res.status(404).json({ error: 'Tênis não encontrado.' });
      }

      if (linkRunId) {
        await dbQuery('UPDATE runs SET shoe_id = $1 WHERE id = $2 AND user_id = $3', [
          shoeId,
          linkRunId,
          userId,
        ]);
        await dbQuery('UPDATE cloud_runs SET shoe_id = $1 WHERE id = $2 AND user_id = $3', [
          String(shoeId),
          linkRunId,
          userId,
        ]);
        await recalculateUserShoesKm(userId);
      }

      const refreshed = await dbQuery<{
        id: number;
        user_id: string;
        brand: string;
        model: string;
        max_km: number;
        current_km: number;
        category: ShoeCategory;
        is_active: boolean;
        created_at: string;
      }>('SELECT * FROM shoes WHERE id = $1 AND user_id = $2 LIMIT 1', [shoeId, userId]);

      const s = refreshed.rows[0] || updated.rows[0];
      return res.json({
        success: true,
        shoe: {
          id: s.id,
          userId: s.user_id,
          brand: s.brand,
          model: s.model,
          maxKm: Number(s.max_km),
          currentKm: Number(s.current_km),
          category: s.category,
          isActive: Boolean(s.is_active),
          createdAt: s.created_at,
        },
      });
    } catch {
      return res.status(500).json({ error: 'Não foi possível atualizar o tênis.' });
    }
  });

  // DELETE /api/shoes/:id - Delete a user's shoe
  app.delete('/api/shoes/:id', requireSessionUser, async (req: SessionAuthRequest, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!isDbConfigured()) {
      return res.status(503).json({ error: 'Banco de dados indisponível.' });
    }
    if (!isTrustedMutation(req)) {
      return res.status(403).json({ error: 'Origem da requisição não autorizada.' });
    }

    const userId = req.sessionUser!.id;
    const shoeId = parseOptionalInt(req.params['id'], 1, 2_147_483_647);
    if (!shoeId) {
      return res.status(400).json({ error: 'Identificador de tênis inválido.' });
    }

    try {
      const deleted = await dbQuery<{ id: number }>(
        'DELETE FROM shoes WHERE id = $1 AND user_id = $2 RETURNING id',
        [shoeId, userId]
      );
      if (deleted.rows.length === 0) {
        return res.status(404).json({ error: 'Tênis não encontrado.' });
      }
      return res.json({ success: true, deletedId: shoeId });
    } catch {
      return res.status(500).json({ error: 'Não foi possível remover o tênis.' });
    }
  });

  // ---------------- 4. ACTIVITY STREAMS (.FIT / .TCX / .GPX / STRAVA) ----------------

  // GET /api/runs/:id/streams
  app.get('/api/runs/:id/streams', requireSessionUser, async (req: SessionAuthRequest, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!isDbConfigured()) {
      return res.json({ streams: null });
    }
    const userId = req.sessionUser!.id;
    const runId = typeof req.params['id'] === 'string' ? req.params['id'].trim() : '';
    if (!SAFE_RUN_ID_RE.test(runId)) {
      return res.status(400).json({ error: 'Identificador de corrida inválido.' });
    }

    try {
      // Enforce ownership check on the parent run
      const ownerCheck = await dbQuery<{ id: string }>(
        'SELECT id FROM runs WHERE id = $1 AND user_id = $2 LIMIT 1',
        [runId, userId]
      );
      if (ownerCheck.rows.length === 0) {
        return res.status(404).json({ error: 'Corrida não encontrada.' });
      }

      const rows = await dbQuery<{
        id: number;
        run_id: string;
        lat_lng_json: unknown;
        altitude_json: unknown;
        heartrate_json: unknown;
        pace_json: unknown;
        time_offsets_json: unknown;
      }>(
        `SELECT id, run_id, lat_lng_json, altitude_json, heartrate_json, pace_json, time_offsets_json
         FROM activity_streams
         WHERE run_id = $1
         LIMIT 1`,
        [runId]
      );
      const s = rows.rows[0];
      if (!s) {
        return res.json({ streams: null });
      }
      return res.json({
        streams: {
          id: s.id,
          runId: s.run_id,
          latLng: s.lat_lng_json ?? [],
          altitude: s.altitude_json ?? [],
          heartrate: s.heartrate_json ?? [],
          pace: s.pace_json ?? [],
          timeOffsets: s.time_offsets_json ?? [],
        },
      });
    } catch {
      return res.status(500).json({ error: 'Não foi possível carregar os streams da atividade.' });
    }
  });

  // POST /api/runs/:id/streams - Upsert telemetry time-series for an owned run
  app.post('/api/runs/:id/streams', requireSessionUser, async (req: SessionAuthRequest, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!isDbConfigured()) {
      return res.status(503).json({ error: 'Banco de dados indisponível.' });
    }
    if (!isTrustedMutation(req)) {
      return res.status(403).json({ error: 'Origem da requisição não autorizada.' });
    }

    const userId = req.sessionUser!.id;
    const runId = typeof req.params['id'] === 'string' ? req.params['id'].trim() : '';
    if (!SAFE_RUN_ID_RE.test(runId)) {
      return res.status(400).json({ error: 'Identificador de corrida inválido.' });
    }

    try {
      const ownerCheck = await dbQuery<{ id: string }>(
        'SELECT id FROM runs WHERE id = $1 AND user_id = $2 LIMIT 1',
        [runId, userId]
      );
      if (ownerCheck.rows.length === 0) {
        return res.status(404).json({ error: 'Corrida não encontrada para anexar telemetria.' });
      }

      const body = (req.body || {}) as Record<string, unknown>;
      const latLng = sanitizeLatLngArray(body['latLng'] ?? body['lat_lng_json']);
      const altitude = sanitizeNumberArray(body['altitude'] ?? body['altitude_json'], -500, 9000);
      const heartrate = sanitizeNumberArray(body['heartrate'] ?? body['heartrate_json'], 30, 240);
      const pace = sanitizeNumberArray(body['pace'] ?? body['pace_json'], 60, 2400);
      const timeOffsets = sanitizeNumberArray(
        body['timeOffsets'] ?? body['time_offsets_json'],
        0,
        259_200
      );

      if (!latLng && !altitude && !heartrate && !pace && !timeOffsets) {
        return res.status(400).json({ error: 'Envie ao menos uma série temporal válida.' });
      }

      const saved = await dbQuery<{ id: number; run_id: string }>(
        `INSERT INTO activity_streams (run_id, lat_lng_json, altitude_json, heartrate_json, pace_json, time_offsets_json)
         VALUES ($1, $2::jsonb, $3::jsonb, $4::jsonb, $5::jsonb, $6::jsonb)
         ON CONFLICT (run_id)
         DO UPDATE SET
           lat_lng_json = COALESCE(EXCLUDED.lat_lng_json, activity_streams.lat_lng_json),
           altitude_json = COALESCE(EXCLUDED.altitude_json, activity_streams.altitude_json),
           heartrate_json = COALESCE(EXCLUDED.heartrate_json, activity_streams.heartrate_json),
           pace_json = COALESCE(EXCLUDED.pace_json, activity_streams.pace_json),
           time_offsets_json = COALESCE(EXCLUDED.time_offsets_json, activity_streams.time_offsets_json)
         RETURNING id, run_id`,
        [
          runId,
          latLng ? JSON.stringify(latLng) : null,
          altitude ? JSON.stringify(altitude) : null,
          heartrate ? JSON.stringify(heartrate) : null,
          pace ? JSON.stringify(pace) : null,
          timeOffsets ? JSON.stringify(timeOffsets) : null,
        ]
      );

      return res.status(201).json({
        success: true,
        id: saved.rows[0]?.id,
        runId,
        pointsCount: Math.max(
          latLng?.length ?? 0,
          altitude?.length ?? 0,
          heartrate?.length ?? 0,
          pace?.length ?? 0,
          timeOffsets?.length ?? 0
        ),
      });
    } catch {
      return res.status(500).json({ error: 'Não foi possível salvar os streams da atividade.' });
    }
  });

  // ---------------- 5. PRESCRIBED WORKOUTS & COMPLIANCE ----------------

  // GET /api/workouts/prescribed?modality=run|trail
  app.get('/api/workouts/prescribed', requireSessionUser, async (req: SessionAuthRequest, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!isDbConfigured()) {
      return res.json({ workouts: [] });
    }
    const userId = req.sessionUser!.id;
    const rawModality = typeof req.query['modality'] === 'string' ? req.query['modality'].trim() : '';

    try {
      const rows = rawModality
        ? await dbQuery<{
            id: number;
            user_id: string;
            modality: Modality;
            date: string;
            workout_type: string;
            target_distance_km: number | null;
            target_pace: string | null;
            target_hr_zone: string | null;
            matched_run_id: string | null;
            compliance_score_pct: number | null;
          }>(
            `SELECT * FROM prescribed_workouts
             WHERE user_id = $1 AND modality = $2
             ORDER BY date DESC
             LIMIT 100`,
            [userId, normalizeModality(rawModality)]
          )
        : await dbQuery<{
            id: number;
            user_id: string;
            modality: Modality;
            date: string;
            workout_type: string;
            target_distance_km: number | null;
            target_pace: string | null;
            target_hr_zone: string | null;
            matched_run_id: string | null;
            compliance_score_pct: number | null;
          }>(
            `SELECT * FROM prescribed_workouts
             WHERE user_id = $1
             ORDER BY date DESC
             LIMIT 100`,
            [userId]
          );

      return res.json({
        workouts: rows.rows.map((w) => ({
          id: w.id,
          userId: w.user_id,
          modality: w.modality,
          date: w.date,
          workoutType: w.workout_type,
          targetDistanceKm: w.target_distance_km,
          targetPace: w.target_pace,
          targetHrZone: w.target_hr_zone,
          matchedRunId: w.matched_run_id,
          complianceScorePct: w.compliance_score_pct,
        })),
      });
    } catch {
      return res.status(500).json({ error: 'Não foi possível carregar os treinos prescritos.' });
    }
  });

  // POST /api/workouts/prescribed - Save single or batch prescribed workouts from AI coach
  app.post('/api/workouts/prescribed', requireSessionUser, async (req: SessionAuthRequest, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!isDbConfigured()) {
      return res.status(503).json({ error: 'Banco de dados indisponível.' });
    }
    if (!isTrustedMutation(req)) {
      return res.status(403).json({ error: 'Origem da requisição não autorizada.' });
    }

    const userId = req.sessionUser!.id;
    const body = (req.body || {}) as Record<string, unknown>;
    const rawItems = Array.isArray(body['workouts'])
      ? (body['workouts'] as Array<Record<string, unknown>>).slice(0, 60)
      : [body];

    const created: Array<Record<string, unknown>> = [];

    try {
      for (const item of rawItems) {
        const modality = normalizeModality(item['modality'] ?? body['modality']);
        const rawDate = typeof item['date'] === 'string' ? item['date'].trim() : '';
        const parsedDate = rawDate ? new Date(rawDate) : new Date();
        if (Number.isNaN(parsedDate.getTime())) continue;

        const workoutType =
          typeof item['workoutType'] === 'string'
            ? item['workoutType'].trim().slice(0, 60)
            : typeof item['workout_type'] === 'string'
              ? item['workout_type'].trim().slice(0, 60)
              : 'Treino';
        if (!workoutType) continue;

        const targetDistanceKm = parseOptionalNumber(
          item['targetDistanceKm'] ?? item['target_distance_km'],
          0.1,
          300
        );
        const targetPace = sanitizeZoneText(item['targetPace'] ?? item['target_pace']);
        const targetHrZone = sanitizeZoneText(item['targetHrZone'] ?? item['target_hr_zone']);

        const inserted = await dbQuery<{
          id: number;
          user_id: string;
          modality: Modality;
          date: string;
          workout_type: string;
          target_distance_km: number | null;
          target_pace: string | null;
          target_hr_zone: string | null;
          matched_run_id: string | null;
          compliance_score_pct: number | null;
        }>(
          `INSERT INTO prescribed_workouts (
             user_id, modality, date, workout_type, target_distance_km, target_pace, target_hr_zone
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7)
           RETURNING *`,
          [
            userId,
            modality,
            parsedDate.toISOString(),
            workoutType,
            targetDistanceKm,
            targetPace,
            targetHrZone,
          ]
        );
        const w = inserted.rows[0];
        created.push({
          id: w.id,
          userId: w.user_id,
          modality: w.modality,
          date: w.date,
          workoutType: w.workout_type,
          targetDistanceKm: w.target_distance_km,
          targetPace: w.target_pace,
          targetHrZone: w.target_hr_zone,
          matchedRunId: w.matched_run_id,
          complianceScorePct: w.compliance_score_pct,
        });
      }

      if (created.length === 0) {
        return res.status(400).json({ error: 'Nenhum treino prescrito válido para salvar.' });
      }

      return res.status(201).json({ success: true, workouts: created });
    } catch {
      return res.status(500).json({ error: 'Não foi possível salvar os treinos prescritos.' });
    }
  });

  // PATCH /api/workouts/prescribed/:id (and PATCH /api/workouts/prescribed with body.id)
  const handlePatchPrescribed = async (req: SessionAuthRequest, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!isDbConfigured()) {
      return res.status(503).json({ error: 'Banco de dados indisponível.' });
    }
    if (!isTrustedMutation(req)) {
      return res.status(403).json({ error: 'Origem da requisição não autorizada.' });
    }

    const userId = req.sessionUser!.id;
    const body = (req.body || {}) as Record<string, unknown>;
    const workoutId = parseOptionalInt(req.params['id'] ?? body['id'], 1, 2_147_483_647);
    if (!workoutId) {
      return res.status(400).json({ error: 'Identificador de treino prescrito inválido.' });
    }

    try {
      const existingResult = await dbQuery<{
        id: number;
        target_distance_km: number | null;
        target_pace: string | null;
        matched_run_id: string | null;
        compliance_score_pct: number | null;
      }>(
        'SELECT id, target_distance_km, target_pace, matched_run_id, compliance_score_pct FROM prescribed_workouts WHERE id = $1 AND user_id = $2 LIMIT 1',
        [workoutId, userId]
      );
      const existing = existingResult.rows[0];
      if (!existing) {
        return res.status(404).json({ error: 'Treino prescrito não encontrado.' });
      }

      const rawMatchedId = body['matchedRunId'] ?? body['matched_run_id'];
      const matchedRunId =
        typeof rawMatchedId === 'string' && SAFE_RUN_ID_RE.test(rawMatchedId.trim())
          ? rawMatchedId.trim()
          : rawMatchedId === null
            ? null
            : existing.matched_run_id;

      let complianceScorePct = parseOptionalInt(
        body['complianceScorePct'] ?? body['compliance_score_pct'],
        0,
        100
      );

      // Verify ownership of matchedRunId (if provided) and auto-compute compliance score
      let fkMatchedRunId: string | null = matchedRunId;
      if (matchedRunId) {
        const runRow = await dbQuery<{ distance_km: number; pace_seconds: number }>(
          'SELECT distance_km, pace_seconds FROM runs WHERE id = $1 AND user_id = $2 LIMIT 1',
          [matchedRunId, userId]
        );
        if (runRow.rows.length > 0) {
          if (complianceScorePct === null) {
            complianceScorePct = calculateComplianceScorePct({
              targetDistanceKm: existing.target_distance_km,
              targetPace: existing.target_pace,
              actualDistanceKm: Number(runRow.rows[0].distance_km),
              actualPaceSeconds: Number(runRow.rows[0].pace_seconds),
            });
          }
        } else {
          // Allow computing compliance against a cloud_runs record if not yet in runs table
          const cloudRow = await dbQuery<{ distance: number; pace_seconds: number }>(
            'SELECT distance, pace_seconds FROM cloud_runs WHERE id = $1 AND user_id = $2 LIMIT 1',
            [matchedRunId, userId]
          );
          if (cloudRow.rows.length === 0) {
            return res.status(404).json({ error: 'Corrida vinculada não encontrada.' });
          }
          fkMatchedRunId = null; // Avoid FK violation if run only lives in cloud_runs
          if (complianceScorePct === null) {
            complianceScorePct = calculateComplianceScorePct({
              targetDistanceKm: existing.target_distance_km,
              targetPace: existing.target_pace,
              actualDistanceKm: Number(cloudRow.rows[0].distance),
              actualPaceSeconds: Number(cloudRow.rows[0].pace_seconds),
            });
          }
        }
      } else if (rawMatchedId === null) {
        complianceScorePct = null;
      }

      const updated = await dbQuery<{
        id: number;
        user_id: string;
        modality: Modality;
        date: string;
        workout_type: string;
        target_distance_km: number | null;
        target_pace: string | null;
        target_hr_zone: string | null;
        matched_run_id: string | null;
        compliance_score_pct: number | null;
      }>(
        `UPDATE prescribed_workouts
         SET
           matched_run_id = $1,
           compliance_score_pct = $2
         WHERE id = $3 AND user_id = $4
         RETURNING *`,
        [fkMatchedRunId, complianceScorePct, workoutId, userId]
      );

      const w = updated.rows[0];
      return res.json({
        success: true,
        workout: {
          id: w.id,
          userId: w.user_id,
          modality: w.modality,
          date: w.date,
          workoutType: w.workout_type,
          targetDistanceKm: w.target_distance_km,
          targetPace: w.target_pace,
          targetHrZone: w.target_hr_zone,
          matchedRunId: w.matched_run_id,
          complianceScorePct: w.compliance_score_pct,
        },
      });
    } catch {
      return res.status(500).json({ error: 'Não foi possível atualizar a conformidade do treino.' });
    }
  };

  app.patch('/api/workouts/prescribed/:id', requireSessionUser, handlePatchPrescribed);
  app.patch('/api/workouts/prescribed', requireSessionUser, handlePatchPrescribed);
}
