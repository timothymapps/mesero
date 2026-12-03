/**
 * Minimal SQL surface the event helpers need. Every service has its own Prisma client, so this
 * package talks SQL through these adapters instead of depending on one generated client.
 * Table names are unqualified: each service role's search_path points at its own schema.
 */
export interface SqlTx {
  query<R = Record<string, unknown>>(text: string, params?: readonly unknown[]): Promise<R[]>;
}

export interface Db<Tx = SqlTx> {
  transaction<T>(fn: (tx: Tx) => Promise<T>): Promise<T>;
  sql(tx: Tx): SqlTx;
}

/** Structural subset of a Prisma transaction client. */
export interface PrismaTxLike {
  $queryRawUnsafe<T = unknown>(query: string, ...values: unknown[]): Promise<T>;
}

/** Structural subset of a Prisma client. */
export interface PrismaLike<Tx extends PrismaTxLike> {
  $transaction<T>(fn: (tx: Tx) => Promise<T>, options?: { maxWait?: number; timeout?: number }): Promise<T>;
}

export function prismaTx(tx: PrismaTxLike): SqlTx {
  return {
    query: <R>(text: string, params: readonly unknown[] = []) => tx.$queryRawUnsafe<R[]>(text, ...params),
  };
}

/** Adapts a Prisma client. `timeoutMs` bounds the drain transaction (it publishes inside it). */
export function prismaDb<Tx extends PrismaTxLike>(client: PrismaLike<Tx>, timeoutMs = 30_000): Db<Tx> {
  return {
    transaction: (fn) => client.$transaction(fn, { maxWait: 5_000, timeout: timeoutMs }),
    sql: prismaTx,
  };
}

export function toIso(value: unknown): string {
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'string') return new Date(value).toISOString();
  throw new TypeError('expected a timestamp');
}
