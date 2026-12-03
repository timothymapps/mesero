// Idempotency-Key handling (docs/plan/api.md): same key + same body → same response; same key + different
// body → 409 IDEMPOTENCY_CONFLICT.
// Lifecycle: claim (insert a PENDING row, status 0) → run → complete (fill the response in the SAME
// transaction as the state change) or abandon (delete the pending row). A concurrent duplicate that finds the
// row pending waits for it; a pending row older than STALE_MS (crashed request) can be taken over.
// Only successful responses are stored; a failed request may be retried with the same key.
import { createHash } from 'node:crypto';
import type { Prisma, PrismaClient } from '../../generated/prisma/client';
import { isUniqueViolation, WorkforceError } from './errors';

export interface IdemRequest {
  /** Raw `Idempotency-Key` header value (a UUID per the contract). */
  key: string;
  /** Operation name, e.g. "shift.assign". */
  op: string;
  /** Everything that defines "the same request": route target + body. */
  request: unknown;
}

export interface StoredResponse {
  status: number;
  body: unknown;
}

/**
 * Keys are scoped per acting user and operation, so one caller can never read another caller's stored
 * response by reusing their key.
 */
export function scopedKey(actorUserId: string, req: IdemRequest): string {
  return createHash('sha256').update(`${req.op}\u0000${actorUserId}\u0000${req.key}`).digest('hex');
}

export function requestHash(req: IdemRequest): string {
  return createHash('sha256').update(stableJson({ op: req.op, request: req.request })).digest('hex');
}

/** JSON with object keys sorted, so key order in the body does not change the hash. */
export function stableJson(value: unknown): string {
  if (value === undefined) return 'null';
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (value instanceof Date) return JSON.stringify(value.toISOString());
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableJson(v)}`).join(',')}}`;
}

export const PENDING = 0;
export const STALE_MS = 60_000;

type Db = PrismaClient | Prisma.TransactionClient;

/** `token` identifies this owner's claim (its timestamp); a takeover changes it. */
export type Claim = { kind: 'claimed'; token: Date } | { kind: 'stored'; res: StoredResponse } | { kind: 'pending' };

/** Tries to own the key. Throws IDEMPOTENCY_CONFLICT when the key was used for another body. */
export async function claim(db: Db, scoped: string, hash: string, now = new Date()): Promise<Claim> {
  try {
    await db.idempotencyKey.create({
      data: { key: scoped, requestHash: hash, status: PENDING, response: { pending: true }, createdAt: now },
    });
    return { kind: 'claimed', token: now };
  } catch (e) {
    if (!isUniqueViolation(e)) throw e;
  }
  const row = await db.idempotencyKey.findUnique({ where: { key: scoped } });
  if (!row) return { kind: 'pending' }; // the owner just abandoned it; the caller retries
  if (row.requestHash !== hash) throw new WorkforceError('IDEMPOTENCY_CONFLICT');
  if (row.status !== PENDING) return { kind: 'stored', res: { status: row.status, body: row.response } };
  if (row.createdAt.getTime() < now.getTime() - STALE_MS) {
    const { count } = await db.idempotencyKey.updateMany({
      where: { key: scoped, status: PENDING, createdAt: row.createdAt },
      data: { createdAt: now },
    });
    if (count === 1) return { kind: 'claimed', token: now };
  }
  return { kind: 'pending' };
}

/** Stores the response; call inside the state-changing transaction. Fails if the claim was taken over. */
export async function complete(
  tx: Prisma.TransactionClient,
  scoped: string,
  token: Date,
  res: StoredResponse,
): Promise<void> {
  const { count } = await tx.idempotencyKey.updateMany({
    where: { key: scoped, status: PENDING, createdAt: token },
    data: { status: res.status, response: res.body as Prisma.InputJsonValue },
  });
  if (count !== 1) throw new WorkforceError('CONFLICT', 'idempotency claim lost');
}

/** Releases a claim after a failed attempt so the key can be retried. */
export async function abandon(db: Db, scoped: string, token: Date): Promise<void> {
  await db.idempotencyKey.deleteMany({ where: { key: scoped, status: PENDING, createdAt: token } });
}
