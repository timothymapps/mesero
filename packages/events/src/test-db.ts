// Test helper (not exported from the package): a real Postgres per test file, isolated by schema.
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import type { Db } from './db';

export const TEST_DB_URL = process.env.EVENTS_TEST_DATABASE_URL;

if (!TEST_DB_URL && process.env.CI) {
  throw new Error('EVENTS_TEST_DATABASE_URL must be set in CI');
}

export interface TestDb {
  db: Db<pg.PoolClient>;
  pool: pg.Pool;
  close(): Promise<void>;
}

export async function createTestDb(): Promise<TestDb> {
  const schema = `ev_${randomBytes(6).toString('hex')}`;
  const admin = new pg.Client({ connectionString: TEST_DB_URL });
  await admin.connect();
  await admin.query(`CREATE SCHEMA ${schema}`);
  await admin.end();

  const pool = new pg.Pool({ connectionString: TEST_DB_URL, max: 8, options: `-c search_path=${schema}` });
  await pool.query(readFileSync(fileURLToPath(new URL('../sql/shared_tables.sql', import.meta.url)), 'utf8'));

  const db: Db<pg.PoolClient> = {
    async transaction(fn) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const result = await fn(client);
        await client.query('COMMIT');
        return result;
      } catch (e) {
        await client.query('ROLLBACK');
        throw e;
      } finally {
        client.release();
      }
    },
    sql: (client) => ({
      query: async <R>(text: string, params: readonly unknown[] = []) =>
        (await client.query(text, params as unknown[])).rows as R[],
    }),
  };

  return {
    db,
    pool,
    async close() {
      await pool.query(`DROP SCHEMA ${schema} CASCADE`);
      await pool.end();
    },
  };
}
