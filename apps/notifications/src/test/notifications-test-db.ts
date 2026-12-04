// Test helper: a real Postgres per test file, isolated in a throwaway schema with all Notifications migrations applied.
// Set NOTIFICATIONS_TEST_DATABASE_URL (any database with btree_gist where the user may CREATE SCHEMA).
// Skipped locally when unset; required in CI.
import { randomBytes } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import type { PrismaClient } from '../generated/prisma/client';
import { createPrisma } from '../lib/db';

export const NOTIFICATIONS_TEST_DB_URL = process.env.NOTIFICATIONS_TEST_DATABASE_URL;

if (!NOTIFICATIONS_TEST_DB_URL && process.env.CI) {
  throw new Error('NOTIFICATIONS_TEST_DATABASE_URL must be set in CI');
}

export interface NotificationsTestDb {
  prisma: PrismaClient;
  schema: string;
  /** Raw SQL in the throwaway schema (constraint tests need exact SQLSTATEs). */
  query(sql: string, params?: unknown[]): Promise<pg.QueryResult>;
  close(): Promise<void>;
}

const migrationsDir = fileURLToPath(new URL('../../prisma/migrations/', import.meta.url));

export async function createNotificationsTestDb(): Promise<NotificationsTestDb> {
  const url = NOTIFICATIONS_TEST_DB_URL;
  if (!url) throw new Error('NOTIFICATIONS_TEST_DATABASE_URL is not set');
  const schema = `notifications_t_${randomBytes(6).toString('hex')}`;
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  await client.query(`CREATE SCHEMA ${schema}`);
  await client.query(`SET search_path TO ${schema}, public`);
  const dirs = readdirSync(migrationsDir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort();
  for (const d of dirs) {
    await client.query(readFileSync(`${migrationsDir}${d}/migration.sql`, 'utf8'));
  }
  const prisma = createPrisma(url, schema);
  return {
    prisma,
    schema,
    query: (sql, params) => client.query(sql, params as unknown[]),
    async close() {
      await prisma.$disconnect();
      await client.query(`DROP SCHEMA ${schema} CASCADE`);
      await client.end();
    },
  };
}
