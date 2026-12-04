import { prismaDb, type Db } from '@mesero/events';
import type { Prisma, PrismaClient } from '../generated/prisma/client';
import { schemaOf } from './db';

type Tx = Prisma.TransactionClient;

/**
 * `Db` adapter for @mesero/events (consumeOnce, drainOutbox). Their SQL uses unqualified table names
 * (`processed_event`, `outbox_event`), so every transaction pins search_path to this client's schema first.
 */
export function notificationsEventsDb(prisma: PrismaClient, timeoutMs?: number): Db<Tx> {
  const base = prismaDb<Tx>(prisma, timeoutMs);
  const searchPath = `"${schemaOf(prisma)}", public`;
  return {
    sql: base.sql,
    transaction: (fn) =>
      base.transaction(async (tx) => {
        await tx.$queryRawUnsafe(`SELECT set_config('search_path', $1, true)`, searchPath);
        return fn(tx);
      }),
  };
}
