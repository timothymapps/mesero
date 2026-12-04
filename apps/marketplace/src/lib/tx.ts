import type { Prisma, PrismaClient } from '../generated/prisma/client';
import { schemaOf } from './db';

export type MarketplaceTx = Prisma.TransactionClient;

/**
 * Interactive transaction with search_path pinned to this client's schema, so raw SQL and
 * @mesero/events helpers (`enqueue(prismaTx(tx), …)`, which use unqualified table names) hit the
 * Marketplace tables. Use it for every write that also emits an event.
 */
export async function marketplaceTx<T>(
  prisma: PrismaClient,
  fn: (tx: MarketplaceTx) => Promise<T>,
  opts?: { timeoutMs?: number },
): Promise<T> {
  const searchPath = `"${schemaOf(prisma)}", public`;
  return prisma.$transaction(
    async (tx) => {
      await tx.$queryRawUnsafe(`SELECT set_config('search_path', $1, true)`, searchPath);
      return fn(tx);
    },
    { timeout: opts?.timeoutMs ?? 15_000 },
  );
}
