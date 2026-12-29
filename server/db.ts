/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { Pool, QueryResult, QueryResultRow } from 'pg';
import { createPool, isSqlConfigured } from '../src/db/index.ts';

export function isDbConfigured(): boolean {
  return isSqlConfigured();
}

export function getPool(): Pool {
  if (!isSqlConfigured()) {
    throw new Error('Cloud SQL não está configurado no ambiente.');
  }
  return createPool();
}

export async function dbQuery<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params?: unknown[]
): Promise<QueryResult<T>> {
  const pool = getPool();
  return pool.query<T>(text, params);
}

/**
 * Schema DDL is managed by Drizzle (src/db/schema.ts) via Cloud SQL UpdateSchema.
 * Never execute DDL or eager startup probes using the data-only runtime SQL_USER.
 */
export async function initDatabase(): Promise<boolean> {
  return isSqlConfigured();
}
