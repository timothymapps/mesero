import type { ErrorCode } from '@mesero/contracts';

const STATUS: Partial<Record<ErrorCode, number>> = {
  VALIDATION: 400,
  FORBIDDEN: 403,
  FORBIDDEN_TENANT: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  IDEMPOTENCY_CONFLICT: 409,
  SHIFT_OVERLAP: 409,
  OCCUPIED: 409,
  WORKER_BUSY: 409,
  RATE_LIMITED: 429,
  RATE_BELOW_MINIMUM: 422,
  PAYMENT_REQUIRED: 402,
  PAYOUTS_NOT_ENABLED: 422,
  UNPROCESSABLE: 422,
  BEYOND_HORIZON: 422,
  INTERNAL: 500,
  UNAVAILABLE: 503,
};

/** A domain failure with the API error code it maps to (docs/plan/api.md "Errors"). */
export class MarketplaceError extends Error {
  readonly status: number;
  constructor(
    readonly code: ErrorCode,
    message: string = code,
    /** Per-field messages for VALIDATION (path → message); never contains input values. */
    readonly fields?: Record<string, string>,
    /** RATE_LIMITED only: seconds for the Retry-After header. */
    readonly retryAfterSeconds?: number,
  ) {
    super(message);
    this.name = 'MarketplaceError';
    this.status = STATUS[code] ?? 500;
  }
}

/**
 * Parses input with a contracts schema; failures become VALIDATION with per-field messages.
 * Structural so the contracts' zod instance is used as is (no cross-package zod type coupling).
 */
export function parseInput<T>(schema: { parse(input: unknown): T }, input: unknown): T {
  try {
    return schema.parse(input);
  } catch (e) {
    const issues = (e as { issues?: { message: string; path: (string | number)[] }[] }).issues;
    if (!Array.isArray(issues)) throw e;
    const fields: Record<string, string> = {};
    for (const i of issues) fields[i.path.join('.') || '(root)'] ??= i.message;
    throw new MarketplaceError('VALIDATION', issues.map((i) => i.message).join('; '), fields);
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
