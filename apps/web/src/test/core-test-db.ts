// Test helper: a real Postgres per test file, isolated in a throwaway schema with all Core migrations applied.
// Set CORE_TEST_DATABASE_URL (any database where the user may CREATE SCHEMA). Skipped locally when unset;
// required in CI.
import { randomBytes } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import type { PrismaClient } from '../generated/prisma/client';
import { createPrisma } from '../lib/db';

export const CORE_TEST_DB_URL = process.env.CORE_TEST_DATABASE_URL;

if (!CORE_TEST_DB_URL && process.env.CI) {
  throw new Error('CORE_TEST_DATABASE_URL must be set in CI');
}

export interface CoreTestDb {
  prisma: PrismaClient;
  close(): Promise<void>;
}

const migrationsDir = fileURLToPath(new URL('../../prisma/migrations/', import.meta.url));

export async function createCoreTestDb(): Promise<CoreTestDb> {
  const url = CORE_TEST_DB_URL;
  if (!url) throw new Error('CORE_TEST_DATABASE_URL is not set');
  const schema = `core_t_${randomBytes(6).toString('hex')}`;
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    await client.query(`CREATE SCHEMA ${schema}`);
    await client.query(`SET search_path TO ${schema}, public`);
    const dirs = readdirSync(migrationsDir, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name)
      .sort();
    for (const d of dirs) {
      await client.query(readFileSync(`${migrationsDir}${d}/migration.sql`, 'utf8'));
    }
  } finally {
    await client.end();
  }
  const prisma = createPrisma(url, schema);
  return {
    prisma,
    async close() {
      await prisma.$disconnect();
      const c = new pg.Client({ connectionString: url });
      await c.connect();
      await c.query(`DROP SCHEMA ${schema} CASCADE`);
      await c.end();
    },
  };
}
