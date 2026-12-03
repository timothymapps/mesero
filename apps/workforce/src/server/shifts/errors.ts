import type { ErrorCode } from '@mesero/contracts';

const STATUS: Partial<Record<ErrorCode, number>> = {
  VALIDATION: 400,
  FORBIDDEN_TENANT: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  IDEMPOTENCY_CONFLICT: 409,
  SHIFT_OVERLAP: 409,
  OCCUPIED: 409,
  UNPROCESSABLE: 422,
  INTERNAL: 500,
};

/** A domain failure with the API error code it maps to (docs/plan/api.md "Errors"). */
export class WorkforceError extends Error {
  readonly status: number;
  constructor(
    readonly code: ErrorCode,
    message: string = code,
  ) {
    super(message);
    this.name = 'WorkforceError';
    this.status = STATUS[code] ?? 500;
  }
}

/**
 * Postgres SQLSTATE of an error thrown through Prisma (with or without a driver adapter) or `pg`.
 * Walks `cause` chains and the adapter's `meta.driverAdapterError`.
 */
export function pgCode(err: unknown): string | undefined {
  const seen = new Set<unknown>();
  const stack: unknown[] = [err];
  let fallback: string | undefined;
  while (stack.length) {
    const e = stack.pop();
    if (!e || typeof e !== 'object' || seen.has(e)) continue;
    seen.add(e);
    const o = e as Record<string, unknown>;
    // The adapter's `originalCode` is the SQLSTATE; a bare `code` may be Prisma's own (P1xxx–P6xxx).
    if (typeof o.originalCode === 'string' && SQLSTATE.test(o.originalCode)) return o.originalCode;
    if (typeof o.code === 'string' && SQLSTATE.test(o.code) && !PRISMA_CODE.test(o.code)) fallback ??= o.code;
    stack.push(o.cause, (o.meta as Record<string, unknown> | undefined)?.driverAdapterError);
  }
  return fallback;
}

const SQLSTATE = /^[0-9A-Z]{5}$/;
const PRISMA_CODE = /^P[1-6]\d{3}$/;

/** Prisma's unique-constraint error code (any target). */
export function isUniqueViolation(err: unknown): boolean {
  return (err as { code?: unknown })?.code === 'P2002' || pgCode(err) === '23505';
}
