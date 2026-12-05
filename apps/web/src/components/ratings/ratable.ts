import type { MatchDto } from '@mesero/contracts';

// Statuses a worker can rate: Marketplace accepts ratings for COMPLETED and PAID matches. With Pago automático a
// match goes from CONFIRMED straight to PAID once the shift is marked worked, so filtering on COMPLETED alone hid it.
const RATABLE: ReadonlySet<MatchDto['status']> = new Set(['COMPLETED', 'PAID']);

/** The matches the worker can still see and rate (completed, paid or not). */
export function ratableMatches(matches: readonly MatchDto[] | null): MatchDto[] | null {
  return matches ? matches.filter((m) => RATABLE.has(m.status)) : null;
}
