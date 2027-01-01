/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { dbQuery } from './db.ts';
import { sendPushToUser } from './pushRoutes.ts';
import { getStravaRedirectUri } from './oauthHelpers.ts';
import { findDuplicateRun } from './runDeduplication.ts';

export const STRAVA_AUTHORIZE_URL = 'https://www.strava.com/oauth/authorize';
const STRAVA_TOKEN_URL = 'https://www.strava.com/oauth/token';
const STRAVA_DEAUTHORIZE_URL = 'https://www.strava.com/oauth/deauthorize';
const STRAVA_API_BASE = 'https://www.strava.com/api/v3';
export const STRAVA_SCOPE = 'read,activity:read_all';

export type WorkoutType = 'Treino' | 'Leve' | 'Longão' | 'Intervalado' | 'Ritmo' | 'Prova' | 'Trail';

export interface StravaAthleteSummary {
  id: number;
  firstname?: string;
  lastname?: string;
  profile_medium?: string;
  profile?: string;
}

interface StravaTokenResponse {
  access_token: string;
  refresh_token: string;
  expires_at: number;
  scope?: string;
  athlete?: StravaAthleteSummary;
}

interface StravaActivity {
  id: number;
  name?: string;
  type?: string;
  sport_type?: string;
  workout_type?: number | null;
  distance?: number; // meters
  moving_time?: number; // seconds
  elapsed_time?: number; // seconds
  total_elevation_gain?: number; // meters
  start_date_local?: string; // ISO local string e.g. 2026-12-20T06:30:00Z
  average_heartrate?: number;
  max_heartrate?: number;
  average_cadence?: number; // Strava returns single-foot strides/min for running (~80–100)
  average_watts?: number;
  map?: {
    summary_polyline?: string | null;
  };
}

export interface SyncedRunDto {
  id: string;
  stravaActivityId: string;
  stravaUrl: string;
  date: string;
  startTime?: string;
  distance: number;
  timeSeconds: number;
  paceSeconds: number;
  type: WorkoutType;
  notes?: string;
  elevationGain?: number;
  avgHr?: number;
  maxHr?: number;
  avgCadence?: number;
  avgWatts?: number;
  summaryPolyline?: string;
  source: 'strava_api';
}

interface RunDbRow {
  id: string;
  strava_activity_id: string;
  strava_url: string;
  date: string;
  start_time: string | null;
  distance_km: number;
  time_seconds: number;
  pace_seconds: number;
  type: string;
  notes: string | null;
  elevation_gain: number | null;
  avg_hr: number | null;
  max_hr: number | null;
  avg_cadence: number | null;
  avg_watts: number | null;
  summary_polyline: string | null;
}

function stripEnvQuotes(raw: string | undefined): string {
  const trimmed = raw?.trim() || '';
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

function getClientCredentials(): { clientId: string; clientSecret: string } {
  const clientId = stripEnvQuotes(process.env['STRAVA_CLIENT_ID']);
  const clientSecret = stripEnvQuotes(process.env['STRAVA_CLIENT_SECRET']);
  if (!clientId || !clientSecret) {
    throw new Error('STRAVA_CLIENT_ID ou STRAVA_CLIENT_SECRET não configurados no servidor.');
  }
  return { clientId, clientSecret };
}

export function buildStravaAuthorizeUrl(state: string, redirectUri?: string): string {
  const clientId = stripEnvQuotes(process.env['STRAVA_CLIENT_ID']);
  if (!clientId) {
    throw new Error('STRAVA_CLIENT_ID não configurado no servidor.');
  }
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri || getStravaRedirectUri(),
    response_type: 'code',
    approval_prompt: 'auto',
    scope: STRAVA_SCOPE,
    state,
  });
  return `${STRAVA_AUTHORIZE_URL}?${params.toString()}`;
}

export async function exchangeCodeForTokens(code: string): Promise<StravaTokenResponse> {
  const { clientId, clientSecret } = getClientCredentials();
  const resp = await fetch(STRAVA_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      code,
      grant_type: 'authorization_code',
    }),
  });
  const data = (await resp.json()) as Partial<StravaTokenResponse> & { message?: string };
  if (!resp.ok || !data.access_token || !data.refresh_token || !data.expires_at) {
    throw new Error(data.message || 'Falha ao trocar o código OAuth pelos tokens do Strava.');
  }
  return data as StravaTokenResponse;
}

export class StravaAccountConflictError extends Error {
  constructor() {
    super(
      'Esta conta Strava já está vinculada a outro perfil no aplicativo. Desconecte-a da outra conta antes de vincular aqui.'
    );
    this.name = 'StravaAccountConflictError';
  }
}

/**
 * Links a Strava OAuth connection strictly to an existing native user (`targetUserId`).
 * Never overwrites `users.name`, `users.profile_picture`, `users.cpf`, `users.full_name`,
 * `users.birth_date`, or `users.email`. Strava display metadata stays isolated in `strava_connections`.
 */
export async function linkStravaConnectionToUser(
  targetUserId: string,
  tokenData: StravaTokenResponse,
  scopeText?: string
): Promise<{ userId: string; athleteId: number; stravaName: string; stravaAvatar: string | null }> {
  const athlete = tokenData.athlete;
  if (!athlete?.id) {
    throw new Error('Resposta do Strava não trouxe o identificador do atleta.');
  }
  const athleteId = Number(athlete.id);
  const stravaName =
    [athlete.firstname, athlete.lastname].filter(Boolean).join(' ').trim() ||
    `Atleta #${athleteId}`;
  const stravaAvatar = athlete.profile_medium || athlete.profile || null;

  // Verify the native user exists
  const targetUserRes = await dbQuery<{ id: string }>(
    'SELECT id FROM users WHERE id = $1 LIMIT 1',
    [targetUserId]
  );
  if (!targetUserRes.rows[0]?.id) {
    throw new Error('Perfil nativo não encontrado para vincular a conta Strava.');
  }

  // Check whether this Strava athlete is already linked to a different user
  const existingConnRes = await dbQuery<{
    user_id: string;
    has_native_identity: boolean;
  }>(
    `SELECT sc.user_id,
            (u.uid IS NOT NULL OR u.cpf IS NOT NULL OR u.password_hash IS NOT NULL) AS has_native_identity
       FROM strava_connections sc
       JOIN users u ON u.id = sc.user_id
      WHERE sc.strava_athlete_id = $1
      LIMIT 1`,
    [athleteId]
  );

  const existingConn = existingConnRes.rows[0];
  if (existingConn && existingConn.user_id !== targetUserId) {
    if (existingConn.has_native_identity) {
      throw new StravaAccountConflictError();
    }
    // Migrate legacy Strava-only stub runs cleanly to the native profile before transferring connection
    await dbQuery(
      `UPDATE runs
          SET user_id = $1
        WHERE user_id = $2
          AND strava_activity_id NOT IN (
            SELECT strava_activity_id FROM runs WHERE user_id = $1
          )`,
      [targetUserId, existingConn.user_id]
    );
    await dbQuery('DELETE FROM strava_connections WHERE user_id = $1', [existingConn.user_id]);
  }

  // Upsert EXCLUSIVELY in strava_connections — native `users` profile remains untouched
  await dbQuery(
    `INSERT INTO strava_connections (
       user_id, strava_athlete_id, strava_athlete_name, strava_athlete_avatar,
       access_token, refresh_token, expires_at, scope, connected_at
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW())
     ON CONFLICT (user_id) DO UPDATE SET
       strava_athlete_id = EXCLUDED.strava_athlete_id,
       strava_athlete_name = EXCLUDED.strava_athlete_name,
       strava_athlete_avatar = EXCLUDED.strava_athlete_avatar,
       access_token = EXCLUDED.access_token,
       refresh_token = EXCLUDED.refresh_token,
       expires_at = EXCLUDED.expires_at,
       scope = COALESCE(EXCLUDED.scope, strava_connections.scope)`,
    [
      targetUserId,
      athleteId,
      stravaName,
      stravaAvatar,
      tokenData.access_token,
      tokenData.refresh_token,
      Math.floor(tokenData.expires_at),
      scopeText || tokenData.scope || STRAVA_SCOPE,
    ]
  );

  return { userId: targetUserId, athleteId, stravaName, stravaAvatar };
}

/**
 * Checks expires_at before every Strava API call and refreshes automatically if expired (5-min buffer).
 */
export async function getValidAccessToken(userId: string): Promise<string> {
  const result = await dbQuery<{
    access_token: string;
    refresh_token: string;
    expires_at: string;
  }>(
    'SELECT access_token, refresh_token, expires_at FROM strava_connections WHERE user_id = $1 LIMIT 1',
    [userId]
  );
  const conn = result.rows[0];
  if (!conn) {
    throw new Error('Conta Strava não está conectada.');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const expiresAtSec = Number(conn.expires_at);
  if (expiresAtSec > nowSec + 300) {
    return conn.access_token;
  }

  const { clientId, clientSecret } = getClientCredentials();
  const resp = await fetch(STRAVA_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      grant_type: 'refresh_token',
      refresh_token: conn.refresh_token,
    }),
  });
  const data = (await resp.json()) as Partial<StravaTokenResponse> & { message?: string };
  if (!resp.ok || !data.access_token || !data.refresh_token || !data.expires_at) {
    throw new Error(data.message || 'Falha ao renovar o token do Strava.');
  }

  await dbQuery(
    'UPDATE strava_connections SET access_token = $1, refresh_token = $2, expires_at = $3 WHERE user_id = $4',
    [data.access_token, data.refresh_token, Math.floor(data.expires_at), userId]
  );
  return data.access_token;
}

function classifyWorkoutType(activity: StravaActivity, distanceKm: number): WorkoutType {
  const isTrail =
    activity.sport_type === 'TrailRun' ||
    activity.type === 'TrailRun' ||
    /\b(trail|trilha|montanha|serra|morro|skyrun|mountain)\b/i.test(activity.name || '');

  if (isTrail) return 'Trail';
  if (activity.workout_type === 1) return 'Prova';
  if (activity.workout_type === 3) return 'Intervalado';
  if (activity.workout_type === 2 || distanceKm >= 14) return 'Longão';
  return 'Treino';
}

function isRunActivity(activity: StravaActivity): boolean {
  return (
    activity.type === 'Run' ||
    activity.type === 'TrailRun' ||
    activity.sport_type === 'Run' ||
    activity.sport_type === 'TrailRun'
  );
}

function parseLocalDateAndTime(startDateLocal?: string): { date: string; startTime?: string } | null {
  if (!startDateLocal || typeof startDateLocal !== 'string') return null;
  const match = startDateLocal.match(/^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/);
  if (!match) return null;
  return { date: match[1], startTime: match[2] };
}

function mapDbRowToDto(row: RunDbRow): SyncedRunDto {
  const allowed: WorkoutType[] = ['Treino', 'Leve', 'Longão', 'Intervalado', 'Ritmo', 'Prova', 'Trail'];
  const type = allowed.includes(row.type as WorkoutType) ? (row.type as WorkoutType) : 'Treino';
  return {
    id: row.id,
    stravaActivityId: String(row.strava_activity_id),
    stravaUrl: row.strava_url,
    date: row.date,
    ...(row.start_time ? { startTime: row.start_time } : {}),
    distance: Number(row.distance_km),
    timeSeconds: Number(row.time_seconds),
    paceSeconds: Number(row.pace_seconds),
    type,
    ...(row.notes ? { notes: row.notes } : {}),
    ...(row.elevation_gain !== null ? { elevationGain: Number(row.elevation_gain) } : {}),
    ...(row.avg_hr !== null ? { avgHr: Number(row.avg_hr) } : {}),
    ...(row.max_hr !== null ? { maxHr: Number(row.max_hr) } : {}),
    ...(row.avg_cadence !== null ? { avgCadence: Number(row.avg_cadence) } : {}),
    ...(row.avg_watts !== null ? { avgWatts: Number(row.avg_watts) } : {}),
    ...(row.summary_polyline ? { summaryPolyline: row.summary_polyline } : {}),
    source: 'strava_api',
  };
}

async function upsertStravaActivity(
  userId: string,
  activity: StravaActivity
): Promise<{
  saved: boolean;
  isNew: boolean;
  duplicate?: boolean;
  duplicateMessage?: string;
  distanceKm?: number;
  paceSeconds?: number;
  name?: string;
}> {
  if (!isRunActivity(activity)) return { saved: false, isNew: false };
  const distanceMeters = Number(activity.distance || 0);
  const movingTime = Math.round(Number(activity.moving_time || activity.elapsed_time || 0));
  if (distanceMeters <= 0 || movingTime <= 0) return { saved: false, isNew: false };

  const dateInfo = parseLocalDateAndTime(activity.start_date_local);
  if (!dateInfo) return { saved: false, isNew: false };

  const distanceKm = Math.round((distanceMeters / 1000) * 100) / 100;
  const paceSeconds = movingTime / distanceKm;
  const workoutType = classifyWorkoutType(activity, distanceKm);
  const elevationGain =
    typeof activity.total_elevation_gain === 'number' && activity.total_elevation_gain >= 0
      ? Math.round(activity.total_elevation_gain)
      : null;
  const avgHr =
    typeof activity.average_heartrate === 'number' && activity.average_heartrate >= 60
      ? Math.round(activity.average_heartrate)
      : null;
  const maxHr =
    typeof activity.max_heartrate === 'number' && activity.max_heartrate >= 60
      ? Math.round(activity.max_heartrate)
      : null;
  // Strava API returns single-foot cadence (strides/min) for running; double to SPM when < 130
  let avgCadence: number | null = null;
  if (typeof activity.average_cadence === 'number' && Number.isFinite(activity.average_cadence) && activity.average_cadence >= 50) {
    const spm = activity.average_cadence < 130 ? activity.average_cadence * 2 : activity.average_cadence;
    if (spm >= 80 && spm <= 260) {
      avgCadence = Math.round(spm);
    }
  }
  const avgWatts =
    typeof activity.average_watts === 'number' && Number.isFinite(activity.average_watts) && activity.average_watts >= 40 && activity.average_watts <= 1000
      ? Math.round(activity.average_watts)
      : null;
  const rawPolyline = activity.map?.summary_polyline;
  const summaryPolyline =
    typeof rawPolyline === 'string' && rawPolyline.length > 0
      ? rawPolyline.slice(0, 10000)
      : null;
  const stravaActivityId = Number(activity.id);
  if (!Number.isSafeInteger(stravaActivityId) || stravaActivityId <= 0) {
    return { saved: false, isNew: false };
  }
  const stravaUrl = `https://www.strava.com/activities/${stravaActivityId}`;
  const runId = `strava-${stravaActivityId}`;
  const rawName = activity.name?.trim() || '';
  const isStravaTrailRun = activity.sport_type === 'TrailRun' || activity.type === 'TrailRun';
  const notes = isStravaTrailRun
    ? rawName
      ? /\b(trail|trilha|montanha|serra|skyrun|mountain)\b/i.test(rawName)
        ? rawName
        : `${rawName} · Trail`
      : 'Trail Run'
    : rawName || null;

  // Centralized deduplication: check existing runs & cloud_runs for this user within ±5 min UTC & ±10% distance
  const existingRunsRes = await dbQuery<{
    id: string;
    date: string;
    start_time: string | null;
    distance_km: number;
    time_seconds: number;
    strava_activity_id: string | null;
    origin_table: 'runs' | 'cloud_runs';
  }>(
    `SELECT id, date, start_time, distance_km, time_seconds, strava_activity_id::text AS strava_activity_id, 'runs'::text AS origin_table
       FROM runs
      WHERE user_id = $1
        AND ABS(date::date - $2::date) <= 1
     UNION ALL
     SELECT id, date, start_time, distance AS distance_km, time_seconds, strava_activity_id, 'cloud_runs'::text AS origin_table
       FROM cloud_runs
      WHERE user_id = $1
        AND ABS(date::date - $2::date) <= 1`,
    [userId, dateInfo.date]
  );

  const dupCheck = findDuplicateRun(
    {
      id: runId,
      date: dateInfo.date,
      startTime: dateInfo.startTime || null,
      distance: distanceKm,
      timeSeconds: movingTime,
      stravaActivityId: String(stravaActivityId),
    },
    existingRunsRes.rows.map(r => ({
      id: r.id,
      date: r.date,
      startTime: r.start_time,
      distance: Number(r.distance_km),
      timeSeconds: Number(r.time_seconds),
      stravaActivityId: r.strava_activity_id,
      originTable: r.origin_table,
    }))
  );

  if (dupCheck.isDuplicate && dupCheck.existingRun) {
    const matched = dupCheck.existingRun as { id: string; originTable: 'runs' | 'cloud_runs' };
    if (matched.originTable === 'cloud_runs') {
      // Enrich missing telemetry metadata on existing cloud_runs record without inserting a duplicate
      await dbQuery(
        `UPDATE cloud_runs
            SET elevation_gain = COALESCE(elevation_gain, $1),
                avg_hr = COALESCE(avg_hr, $2),
                max_hr = COALESCE(max_hr, $3),
                avg_cadence = COALESCE(avg_cadence, $4),
                avg_watts = COALESCE(avg_watts, $5),
                summary_polyline = COALESCE(summary_polyline, $6),
                strava_url = COALESCE(strava_url, $7),
                strava_activity_id = COALESCE(strava_activity_id, $8),
                notes = COALESCE(NULLIF(notes, ''), $9),
                updated_at = NOW()
          WHERE user_id = $10 AND id = $11`,
        [
          elevationGain,
          avgHr,
          maxHr,
          avgCadence,
          avgWatts,
          summaryPolyline,
          stravaUrl,
          String(stravaActivityId),
          notes,
          userId,
          matched.id,
        ]
      );
      return {
        saved: false,
        isNew: false,
        duplicate: true,
        duplicateMessage: dupCheck.message,
        distanceKm,
        paceSeconds,
        name: notes || undefined,
      };
    }

    // Duplicate matched an existing `runs` record with a different ID: enrich missing metadata in-place
    await dbQuery(
      `UPDATE runs
          SET elevation_gain = COALESCE(elevation_gain, $1),
              avg_hr = COALESCE(avg_hr, $2),
              max_hr = COALESCE(max_hr, $3),
              avg_cadence = COALESCE(avg_cadence, $4),
              avg_watts = COALESCE(avg_watts, $5),
              summary_polyline = COALESCE(summary_polyline, $6),
              notes = COALESCE(NULLIF(notes, ''), $7)
        WHERE user_id = $8 AND id = $9`,
      [elevationGain, avgHr, maxHr, avgCadence, avgWatts, summaryPolyline, notes, userId, matched.id]
    );
    return {
      saved: false,
      isNew: false,
      duplicate: true,
      duplicateMessage: dupCheck.message,
      distanceKm,
      paceSeconds,
      name: notes || undefined,
    };
  }

  const upsertRes = await dbQuery<{ is_new: boolean }>(
    `INSERT INTO runs (
       id, user_id, strava_activity_id, date, start_time, distance_km, time_seconds,
       pace_seconds, type, notes, elevation_gain, avg_hr, max_hr, avg_cadence, avg_watts,
       summary_polyline, strava_url, source
     ) VALUES (
       $1, $2, $3, $4, $5, $6, $7,
       $8, $9, $10, $11, $12, $13, $14, $15,
       $16, $17, 'strava_api'
     )
     ON CONFLICT (user_id, strava_activity_id) DO UPDATE SET
       date = EXCLUDED.date,
       start_time = EXCLUDED.start_time,
       distance_km = EXCLUDED.distance_km,
       time_seconds = EXCLUDED.time_seconds,
       pace_seconds = EXCLUDED.pace_seconds,
       type = EXCLUDED.type,
       notes = COALESCE(runs.notes, EXCLUDED.notes),
       elevation_gain = COALESCE(EXCLUDED.elevation_gain, runs.elevation_gain),
       avg_hr = COALESCE(EXCLUDED.avg_hr, runs.avg_hr),
       max_hr = COALESCE(EXCLUDED.max_hr, runs.max_hr),
       avg_cadence = COALESCE(EXCLUDED.avg_cadence, runs.avg_cadence),
       avg_watts = COALESCE(EXCLUDED.avg_watts, runs.avg_watts),
       summary_polyline = COALESCE(EXCLUDED.summary_polyline, runs.summary_polyline),
       strava_url = EXCLUDED.strava_url
     RETURNING (xmax = 0) AS is_new`,
    [
      runId,
      userId,
      stravaActivityId,
      dateInfo.date,
      dateInfo.startTime || null,
      distanceKm,
      movingTime,
      paceSeconds,
      workoutType,
      notes,
      elevationGain,
      avgHr,
      maxHr,
      avgCadence,
      avgWatts,
      summaryPolyline,
      stravaUrl,
    ]
  );

  return {
    saved: true,
    isNew: Boolean(upsertRes.rows[0]?.is_new),
    distanceKm,
    paceSeconds,
    name: notes || undefined,
  };
}

export async function getUserSyncedRuns(userId: string): Promise<SyncedRunDto[]> {
  const result = await dbQuery<RunDbRow>(
    `SELECT id, strava_activity_id, strava_url, date, start_time, distance_km, time_seconds,
            pace_seconds, type, notes, elevation_gain, avg_hr, max_hr, avg_cadence, avg_watts,
            summary_polyline
     FROM runs
     WHERE user_id = $1
     ORDER BY date DESC, start_time DESC NULLS LAST`,
    [userId]
  );
  return result.rows.map(mapDbRowToDto);
}

export async function syncAthleteActivities(
  userId: string,
  options?: { perPage?: number; maxPages?: number }
): Promise<{ syncedCount: number; duplicateMessages: string[]; runs: SyncedRunDto[]; lastSyncedAt: string }> {
  const accessToken = await getValidAccessToken(userId);
  const perPage = Math.min(100, Math.max(10, options?.perPage ?? 50));
  const maxPages = Math.min(10, Math.max(1, options?.maxPages ?? 3));

  let syncedCount = 0;
  let newCount = 0;
  const duplicateMessages: string[] = [];
  for (let page = 1; page <= maxPages; page++) {
    const url = `${STRAVA_API_BASE}/athlete/activities?per_page=${perPage}&page=${page}`;
    const resp = await fetch(url, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!resp.ok) {
      throw new Error(`Strava API retornou status ${resp.status} ao buscar atividades.`);
    }
    const activities = (await resp.json()) as StravaActivity[];
    if (!Array.isArray(activities) || activities.length === 0) break;

    for (const act of activities) {
      const outcome = await upsertStravaActivity(userId, act);
      if (outcome.saved) syncedCount++;
      if (outcome.isNew) newCount++;
      if (outcome.duplicate && outcome.duplicateMessage) {
        duplicateMessages.push(outcome.duplicateMessage);
      }
    }
    if (activities.length < perPage) break;
  }

  const syncTimestamp = new Date().toISOString();
  await dbQuery(
    'UPDATE strava_connections SET last_synced_at = $1 WHERE user_id = $2',
    [syncTimestamp, userId]
  );

  if (newCount > 0) {
    void sendPushToUser(userId, {
      title: 'Strava sincronizado!',
      body:
        newCount === 1
          ? '1 nova corrida foi importada para o seu diário.'
          : `${newCount} novas corridas foram importadas para o seu diário.`,
      tag: 'corridas-strava-sync',
      url: '/',
      renotify: true,
    });
  }

  const runs = await getUserSyncedRuns(userId);
  return { syncedCount, duplicateMessages, runs, lastSyncedAt: syncTimestamp };
}

export async function handleStravaWebhookActivityEvent(
  athleteId: number,
  activityId: number,
  aspectType: 'create' | 'update' | 'delete'
): Promise<void> {
  const connRes = await dbQuery<{ user_id: string }>(
    'SELECT user_id FROM strava_connections WHERE strava_athlete_id = $1 LIMIT 1',
    [athleteId]
  );
  const userId = connRes.rows[0]?.user_id;
  if (!userId) return;

  if (aspectType === 'delete') {
    await dbQuery(
      'DELETE FROM runs WHERE user_id = $1 AND strava_activity_id = $2',
      [userId, activityId]
    );
    return;
  }

  const accessToken = await getValidAccessToken(userId);
  const resp = await fetch(`${STRAVA_API_BASE}/activities/${activityId}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!resp.ok) return;
  const activity = (await resp.json()) as StravaActivity;
  const outcome = await upsertStravaActivity(userId, activity);
  await dbQuery(
    'UPDATE strava_connections SET last_synced_at = NOW() WHERE user_id = $1',
    [userId]
  );

  if (aspectType === 'create' && outcome.isNew && outcome.distanceKm) {
    const distLabel = outcome.distanceKm.toFixed(2).replace('.', ',');
    const paceRounded = outcome.paceSeconds ? Math.round(outcome.paceSeconds) : 0;
    const paceLabel =
      paceRounded > 0
        ? ` · ${Math.floor(paceRounded / 60)}:${String(paceRounded % 60).padStart(2, '0')} /km`
        : '';
    void sendPushToUser(userId, {
      title: 'Nova corrida do Strava!',
      body: `${outcome.name ? `${outcome.name}: ` : ''}${distLabel} km${paceLabel}`,
      tag: `strava-activity-${activityId}`,
      url: '/',
      renotify: true,
    });
  }
}

/**
 * Disconnects ONLY the Strava integration for `userId`.
 * Preserves the native user profile, active native sessions, and all historical runs (`runs` & `cloud_runs`).
 */
export async function disconnectStravaAccount(userId: string): Promise<void> {
  try {
    const accessToken = await getValidAccessToken(userId);
    await fetch(STRAVA_DEAUTHORIZE_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ access_token: accessToken }),
    });
  } catch (err) {
    console.warn('Strava deauthorize request skipped/failed:', err);
  }

  await dbQuery('DELETE FROM strava_connections WHERE user_id = $1', [userId]);
}
