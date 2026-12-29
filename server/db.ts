/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Pool, type QueryResult, type QueryResultRow } from 'pg';

const globalForDb = globalThis as typeof globalThis & {
  __corridasPgPool?: Pool;
  __corridasDbInitialized?: boolean;
  __corridasDbInitPromise?: Promise<boolean>;
};

export function isDbConfigured(): boolean {
  const url = process.env['DATABASE_URL']?.trim();
  return Boolean(url && /^postgres(ql)?:\/\//i.test(url));
}

function getSslConfig(connectionString: string): boolean | { rejectUnauthorized: boolean } {
  if (process.env['DATABASE_SSL'] === 'false') return false;
  try {
    const host = new URL(connectionString).hostname;
    if (host === 'localhost' || host === '127.0.0.1') return false;
  } catch {
    // Fallback to SSL for hosted databases
  }
  return { rejectUnauthorized: false };
}

export function getPool(): Pool {
  if (!globalForDb.__corridasPgPool) {
    const connectionString = process.env['DATABASE_URL']?.trim();
    if (!connectionString) {
      throw new Error('DATABASE_URL is not configured');
    }
    const pool = new Pool({
      connectionString,
      ssl: getSslConfig(connectionString),
      max: 10,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 10_000,
    });
    pool.on('error', (err) => {
      console.error('Unexpected idle PostgreSQL client error:', err?.message || err);
    });
    globalForDb.__corridasPgPool = pool;
  }
  return globalForDb.__corridasPgPool;
}

export async function dbQuery<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params?: unknown[]
): Promise<QueryResult<T>> {
  const pool = getPool();
  return pool.query<T>(text, params);
}

export async function initDatabase(): Promise<boolean> {
  if (!isDbConfigured()) return false;
  if (globalForDb.__corridasDbInitialized) return true;
  if (globalForDb.__corridasDbInitPromise) return globalForDb.__corridasDbInitPromise;

  globalForDb.__corridasDbInitPromise = (async (): Promise<boolean> => {
  try {
    await dbQuery(`
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        strava_athlete_id BIGINT UNIQUE,
        name TEXT,
        profile_picture TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    await dbQuery(`
      CREATE TABLE IF NOT EXISTS strava_connections (
        user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        strava_athlete_id BIGINT UNIQUE NOT NULL,
        access_token TEXT NOT NULL,
        refresh_token TEXT NOT NULL,
        expires_at BIGINT NOT NULL,
        scope TEXT,
        connected_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        last_synced_at TIMESTAMPTZ
      );
    `);

    await dbQuery(`
      CREATE TABLE IF NOT EXISTS sessions (
        token_hash TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        expires_at TIMESTAMPTZ NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    await dbQuery(`
      CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions (expires_at);
    `);

    await dbQuery(`
      CREATE TABLE IF NOT EXISTS runs (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        strava_activity_id BIGINT NOT NULL,
        date TEXT NOT NULL,
        start_time TEXT,
        distance_km DOUBLE PRECISION NOT NULL,
        time_seconds INTEGER NOT NULL,
        pace_seconds DOUBLE PRECISION NOT NULL,
        type TEXT NOT NULL,
        notes TEXT,
        elevation_gain INTEGER,
        avg_hr INTEGER,
        max_hr INTEGER,
        avg_cadence INTEGER,
        max_cadence INTEGER,
        avg_watts INTEGER,
        gap_pace_seconds DOUBLE PRECISION,
        summary_polyline TEXT,
        strava_url TEXT NOT NULL,
        source TEXT NOT NULL DEFAULT 'strava_api',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (user_id, strava_activity_id)
      );
    `);

    await dbQuery(`ALTER TABLE runs ADD COLUMN IF NOT EXISTS avg_cadence INTEGER;`);
    await dbQuery(`ALTER TABLE runs ADD COLUMN IF NOT EXISTS max_cadence INTEGER;`);
    await dbQuery(`ALTER TABLE runs ADD COLUMN IF NOT EXISTS avg_watts INTEGER;`);
    await dbQuery(`ALTER TABLE runs ADD COLUMN IF NOT EXISTS gap_pace_seconds DOUBLE PRECISION;`);

    await dbQuery(`
      CREATE INDEX IF NOT EXISTS idx_runs_user_date ON runs (user_id, date DESC);
    `);

    await dbQuery(`
      CREATE TABLE IF NOT EXISTS oauth_states (
        state_hash TEXT PRIMARY KEY,
        nonce_hash TEXT NOT NULL,
        expires_at TIMESTAMPTZ NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    await dbQuery(`
      CREATE INDEX IF NOT EXISTS idx_oauth_states_expires_at ON oauth_states (expires_at);
    `);

    await dbQuery(`
      CREATE TABLE IF NOT EXISTS app_installs (
        installation_id TEXT PRIMARY KEY,
        is_pwa BOOLEAN NOT NULL DEFAULT FALSE,
        platform TEXT NOT NULL,
        app_version TEXT NOT NULL DEFAULT '2.0.0',
        first_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        access_count INTEGER NOT NULL DEFAULT 1
      );
    `);

    await dbQuery(`
      CREATE TABLE IF NOT EXISTS offline_runs (
        installation_id TEXT NOT NULL REFERENCES app_installs(installation_id) ON DELETE CASCADE,
        id TEXT NOT NULL,
        date TEXT NOT NULL,
        start_time TEXT,
        distance DOUBLE PRECISION NOT NULL,
        time_seconds DOUBLE PRECISION NOT NULL,
        pace_seconds DOUBLE PRECISION NOT NULL,
        type TEXT NOT NULL,
        notes TEXT,
        elevation_gain INTEGER,
        temperature DOUBLE PRECISION,
        weather TEXT,
        avg_hr INTEGER,
        max_hr INTEGER,
        avg_cadence INTEGER,
        max_cadence INTEGER,
        avg_watts INTEGER,
        gap_pace_seconds DOUBLE PRECISION,
        laps JSONB,
        warmup JSONB,
        cooldown JSONB,
        shoe_id TEXT,
        plan_workout_id TEXT,
        strava_activity_id TEXT,
        strava_url TEXT,
        summary_polyline TEXT,
        source TEXT,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        PRIMARY KEY (installation_id, id)
      );
    `);

    await dbQuery(`ALTER TABLE offline_runs ADD COLUMN IF NOT EXISTS avg_cadence INTEGER;`);
    await dbQuery(`ALTER TABLE offline_runs ADD COLUMN IF NOT EXISTS max_cadence INTEGER;`);
    await dbQuery(`ALTER TABLE offline_runs ADD COLUMN IF NOT EXISTS avg_watts INTEGER;`);
    await dbQuery(`ALTER TABLE offline_runs ADD COLUMN IF NOT EXISTS gap_pace_seconds DOUBLE PRECISION;`);

    await dbQuery(`
      CREATE INDEX IF NOT EXISTS idx_offline_runs_install_date ON offline_runs (installation_id, date DESC);
    `);

    await dbQuery(`
      CREATE TABLE IF NOT EXISTS push_subscriptions (
        endpoint TEXT PRIMARY KEY,
        p256dh TEXT NOT NULL,
        auth TEXT NOT NULL,
        installation_id TEXT,
        user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
        platform TEXT NOT NULL DEFAULT 'desktop',
        user_agent TEXT,
        enabled BOOLEAN NOT NULL DEFAULT TRUE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    await dbQuery(`
      CREATE INDEX IF NOT EXISTS idx_push_subscriptions_user_id ON push_subscriptions (user_id);
    `);

    await dbQuery(`
      CREATE INDEX IF NOT EXISTS idx_push_subscriptions_installation_id ON push_subscriptions (installation_id);
    `);

    globalForDb.__corridasDbInitialized = true;
    return true;
  } catch (err) {
    console.error('Failed to initialize PostgreSQL schema:', err);
    return false;
  } finally {
    globalForDb.__corridasDbInitPromise = undefined;
  }
  })();

  return globalForDb.__corridasDbInitPromise;
}
