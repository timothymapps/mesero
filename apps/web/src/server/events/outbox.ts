// Core's bridge to @mesero/events: enqueue domain events inside the same Prisma transaction as the state change,
// and a Db adapter for the drain.
import { enqueue, prismaDb, prismaTx, type Db, type NewEvent, type SqlTx } from '@mesero/events';
import type { EventType } from '@mesero/contracts';
import type { Prisma, PrismaClient } from '../../generated/prisma/client';
import { schemaOf } from '../../lib/db';

export type CoreTx = Prisma.TransactionClient;

/**
 * Raw SQL (outbox insert/drain) is not schema-qualified by the Prisma adapter, so pin search_path to the
 * client's schema for this transaction only. In production that is `core` (also svc_core's default).
 */
async function pinSearchPath(client: PrismaClient, tx: CoreTx): Promise<void> {
  const schema = schemaOf(client).replace(/"/g, '""');
  await tx.$queryRawUnsafe(`SELECT set_config('search_path', $1, true)`, `"${schema}", public`);
}

/** Collects events during a transaction and writes them to the outbox before it commits. */
export function outboxFor(client: PrismaClient, tx: CoreTx) {
  let sql: SqlTx | undefined;
  return async <T extends EventType>(event: NewEvent<T>) => {
    if (!sql) {
      await pinSearchPath(client, tx);
      sql = prismaTx(tx);
    }
    return enqueue(sql, event);
  };
}

/** Db adapter for drainOutbox / consumeOnce over Core's client (search_path pinned per transaction). */
export function coreEventsDb(client: PrismaClient): Db<CoreTx> {
  const base = prismaDb(client as unknown as Parameters<typeof prismaDb<CoreTx>>[0]);
  return {
    transaction: (fn) =>
      base.transaction(async (tx) => {
        await pinSearchPath(client, tx);
        return fn(tx);
      }),
    sql: prismaTx,
  };
}
