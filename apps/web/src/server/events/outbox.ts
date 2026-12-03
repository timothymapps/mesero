// Core's bridge to @mesero/events: enqueue domain events inside the same Prisma transaction as the state change.
import { enqueue, prismaTx, type NewEvent, type SqlTx } from '@mesero/events';
import type { EventType } from '@mesero/contracts';
import type { Prisma, PrismaClient } from '../../generated/prisma/client';
import { schemaOf } from '../../lib/db';

export type CoreTx = Prisma.TransactionClient;

/**
 * Raw SQL (the outbox insert) is not schema-qualified by the Prisma adapter, so pin search_path to the
 * client's schema for this transaction only. In production that is `core` (also svc_core's default).
 */
async function sqlFor(client: PrismaClient, tx: CoreTx): Promise<SqlTx> {
  const schema = schemaOf(client).replace(/"/g, '""');
  await tx.$queryRawUnsafe(`SELECT set_config('search_path', $1, true)`, `"${schema}", public`);
  return prismaTx(tx);
}

/** Collects events during a transaction and writes them to the outbox before it commits. */
export function outboxFor(client: PrismaClient, tx: CoreTx) {
  let sql: SqlTx | undefined;
  return async <T extends EventType>(event: NewEvent<T>) => {
    sql ??= await sqlFor(client, tx);
    return enqueue(sql, event);
  };
}
