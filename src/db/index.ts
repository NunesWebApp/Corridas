/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool, type PoolConfig } from 'pg';
import * as schema from './schema.ts';

declare global {
  var _postgresPool: Pool | undefined;
}

function hasIndividualSqlVars(): boolean {
  return Boolean(
    process.env['SQL_HOST']?.trim() &&
      process.env['SQL_USER']?.trim() &&
      process.env['SQL_DB_NAME']?.trim()
  );
}

function getDatabaseUrl(): string | undefined {
  const url = process.env['DATABASE_URL']?.trim();
  return url ? url : undefined;
}

export function isSqlConfigured(): boolean {
  return hasIndividualSqlVars() || Boolean(getDatabaseUrl());
}

function buildPoolConfig(): PoolConfig {
  const baseConfig: PoolConfig = {
    max: Number(process.env['SQL_POOL_MAX'] || 10),
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 15_000,
  };

  // Prefer explicit SQL_* variables when present (AI Studio managed Cloud SQL or split config)
  if (hasIndividualSqlVars()) {
    const host = process.env['SQL_HOST']!.trim();
    const port = process.env['SQL_PORT'] ? Number(process.env['SQL_PORT']) : undefined;
    const usesSocket = host.startsWith('/');
    const useSsl = !usesSocket && process.env['SQL_SSL'] === 'true';

    return {
      ...baseConfig,
      host,
      ...(port && Number.isFinite(port) ? { port } : {}),
      user: process.env['SQL_USER'],
      password: process.env['SQL_PASSWORD'],
      database: process.env['SQL_DB_NAME'],
      ...(useSsl
        ? { ssl: { rejectUnauthorized: process.env['SQL_SSL_REJECT_UNAUTHORIZED'] !== 'false' } }
        : {}),
    };
  }

  // Fallback to DATABASE_URL (standard for Cloud Run + Cloud SQL Auth Proxy Unix socket):
  // postgresql://user:pass@/dbname?host=/cloudsql/PROJECT_ID:REGION:INSTANCE_NAME
  const databaseUrl = getDatabaseUrl();
  if (databaseUrl) {
    const usesCloudSqlSocket =
      databaseUrl.includes('host=/cloudsql/') || databaseUrl.includes('host=%2Fcloudsql%2F');
    const useSsl = !usesCloudSqlSocket && process.env['SQL_SSL'] === 'true';

    return {
      ...baseConfig,
      connectionString: databaseUrl,
      ...(useSsl
        ? { ssl: { rejectUnauthorized: process.env['SQL_SSL_REJECT_UNAUTHORIZED'] !== 'false' } }
        : usesCloudSqlSocket
          ? { ssl: false }
          : {}),
    };
  }

  return baseConfig;
}

export const createPool = (): Pool => {
  if (!global._postgresPool) {
    global._postgresPool = new Pool(buildPoolConfig());

    global._postgresPool.on('error', (err) => {
      console.error('Unexpected error on idle SQL pool client:', err);
    });
  }
  return global._postgresPool;
};

export async function closePool(): Promise<void> {
  if (global._postgresPool) {
    const poolToClose = global._postgresPool;
    global._postgresPool = undefined;
    await poolToClose.end();
  }
}

const pool = createPool();
export const db = drizzle(pool, { schema });
