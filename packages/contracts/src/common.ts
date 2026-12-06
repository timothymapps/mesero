import { z } from 'zod';
import { CuisineType } from './enums';
import { TOWN_CODES } from './municipios';

export const Id = z.string().min(1).max(64);
export const Uuid = z.guid(); // any 8-4-4-4-12 hex id, as zod 3's uuid(); zod 4's uuid() is RFC-strict
/** ISO-8601 UTC timestamp with offset, e.g. 2026-01-31T22:00:00.000Z. */
export const IsoDateTime = z.string().datetime({ offset: true });
/** Integer cents, never negative. */
export const Cents = z.number().int().min(0).max(100_000_000);
/** Integer cents per hour, strictly positive. */
export const RateCents = z.number().int().min(1).max(1_000_000);
export const TownCode = z.enum(TOWN_CODES);
export type TownCode = z.infer<typeof TownCode>;
export const Weekday = z.number().int().min(0).max(6);
export const Version = z.number().int().min(1);
export const TipNote = z.string().max(280);

/** A restaurant or a worker picks at most this many cuisine types (T1700). */
export const MAX_CUISINE_TYPES = 5;
/** "Tipos de cocina": known values only, no repeats, at most MAX_CUISINE_TYPES (security review F2: arrays are capped). */
export const CuisineTypes = z
  .array(CuisineType)
  .max(MAX_CUISINE_TYPES)
  .refine((list) => new Set(list).size === list.length, { message: 'cuisineTypes: no repeated values' });
/**
 * Cuisine codes read from a text[] column: unknown codes (none are written today; a removed value could be) are
 * dropped, repeats too, and the list is cut at MAX_CUISINE_TYPES, so a stored row always fits CuisineTypes.
 */
export function knownCuisineTypes(stored: readonly string[]): CuisineType[] {
  const known = stored.filter((c): c is CuisineType => CuisineType.safeParse(c).success);
  return [...new Set(known)].slice(0, MAX_CUISINE_TYPES);
}

/** Start must be before end. Use with `.superRefine(startBeforeEnd)` on objects with startAt/endAt. */
export function startBeforeEnd(v: { startAt?: string; endAt?: string }, ctx: z.RefinementCtx): void {
  if (v.startAt && v.endAt && Date.parse(v.startAt) >= Date.parse(v.endAt)) {
    ctx.addIssue({ code: 'custom', path: ['endAt'], message: 'endAt must be after startAt' });
  }
}

export const TimeRange = z
  .object({ startAt: IsoDateTime, endAt: IsoDateTime })
  .superRefine(startBeforeEnd);

export const ErrorCode = z.enum([
  'VALIDATION',
  'UNAUTHENTICATED',
  'FORBIDDEN',
  'FORBIDDEN_TENANT',
  /** T1605: a person tried to decide their own time off or swap request (another team member decides). */
  'SELF_DECISION',
  'NOT_FOUND',
  'CONFLICT',
  'IDEMPOTENCY_CONFLICT',
  'SHIFT_OVERLAP',
  'OCCUPIED',
  'WORKER_BUSY',
  'RATE_LIMITED',
  'PAYMENT_REQUIRED',
  'PAYOUTS_NOT_ENABLED',
  'RATE_BELOW_MINIMUM',
  'UNPROCESSABLE',
  'POSITION_ARCHIVED',
  'BEYOND_HORIZON',
  'INTERNAL',
  'UNAVAILABLE',
]);
export type ErrorCode = z.infer<typeof ErrorCode>;

/** RFC 7807-style error body. */
export const Problem = z.object({
  type: z.string(),
  title: z.string(),
  status: z.number().int().min(400).max(599),
  detail: z.string().optional(),
  code: ErrorCode,
  fields: z.record(z.string(), z.string()).optional(),
});
export type Problem = z.infer<typeof Problem>;

export const PageQuery = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(25),
  cursor: z.string().min(1).max(512).optional(),
});
export type PageQuery = z.infer<typeof PageQuery>;

export function page<T extends z.ZodTypeAny>(item: T) {
  return z.object({ items: z.array(item), nextCursor: z.string().nullable() });
}

export const IdempotencyKey = Uuid;
