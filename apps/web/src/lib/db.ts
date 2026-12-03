import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client';

/** The `core` schema; every query is qualified with it. The connection runs as role `svc_core`. */
export const CORE_SCHEMA = 'core';

/**
 * Every session runs in UTC. The pg adapter sends Dates without an offset and drops the offset when it reads
 * timestamptz, so under a non-UTC session zone (e.g. a local Postgres) writes land hours late and reads come
 * back hours early. Neon defaults to UTC; this makes it explicit everywhere.
 */
const UTC_SESSION = '-c timezone=UTC';

/** `schema` is overridable only so tests can use an isolated throwaway schema. */
export function createPrisma(connectionString: string, schema: string = CORE_SCHEMA): PrismaClient {
  const client = new PrismaClient({ adapter: new PrismaPg({ connectionString, options: UTC_SESSION }, { schema }) });
  schemas.set(client, schema);
  return client;
}

const schemas = new WeakMap<object, string>();

/** The Postgres schema a client created by createPrisma targets (raw SQL must use it too). */
export function schemaOf(client: object): string {
  return schemas.get(client) ?? CORE_SCHEMA;
}

const globalForPrisma = globalThis as unknown as { __corePrisma?: PrismaClient };

/** Lazily created so importing this module never needs env (e.g. during `next build`). */
export function db(): PrismaClient {
  if (!globalForPrisma.__corePrisma) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error('DATABASE_URL is missing');
    globalForPrisma.__corePrisma = createPrisma(url);
  }
  return globalForPrisma.__corePrisma;
}
