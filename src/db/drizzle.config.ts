/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { defineConfig } from 'drizzle-kit';
import * as dotenv from 'dotenv';

dotenv.config();

const databaseUrl = process.env['DATABASE_URL']?.trim();
const sqlHost = process.env['SQL_HOST']?.trim();
const sqlDbName = process.env['SQL_DB_NAME']?.trim();
const user = (process.env['SQL_ADMIN_USER'] || process.env['SQL_USER'])?.trim();
const password = process.env['SQL_ADMIN_PASSWORD'] ?? process.env['SQL_PASSWORD'];

function resolveDbCredentials() {
  if (sqlHost && sqlDbName && user && password !== undefined) {
    return {
      host: sqlHost,
      ...(process.env['SQL_PORT'] ? { port: Number(process.env['SQL_PORT']) } : {}),
      user,
      password,
      database: sqlDbName,
      ssl: false as const,
    };
  }

  if (databaseUrl) {
    return {
      url: databaseUrl,
    };
  }

  throw new Error(
    'Configure DATABASE_URL or SQL_HOST, SQL_DB_NAME, SQL_ADMIN_USER and SQL_ADMIN_PASSWORD in environment variables.'
  );
}

export default defineConfig({
  schema: './src/db/schema.ts',
  out: './drizzle',
  dialect: 'postgresql',
  schemaFilter: ['public'],
  dbCredentials: resolveDbCredentials(),
  verbose: true,
});
