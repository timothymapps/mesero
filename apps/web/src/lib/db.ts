import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client';

/** The `core` schema; every query is qualified with it. The connection runs as role `svc_core`. */
export const CORE_SCHEMA = 'core';

/** `schema` is overridable only so tests can use an isolated throwaway schema. */
export function createPrisma(connectionString: string, schema: string = CORE_SCHEMA): PrismaClient {
  return new PrismaClient({ adapter: new PrismaPg({ connectionString }, { schema }) });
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
