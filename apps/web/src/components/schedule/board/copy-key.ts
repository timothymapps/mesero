// Server-only helper for copyPreviousWeek (T501 review). Kept out of actions.ts: a 'use server' module may only
// export async functions.
import { createHash } from 'node:crypto';

/**
 * Deterministic idempotency key (UUID-shaped) for one copy: same restaurant, source shift, target week and mode →
 * same key, so a double click or a retried "Copiar semana anterior" replays instead of creating duplicates.
 */
export function copyKey(restaurantId: string, sourceShiftId: string, weekStart: string, mode: 'staffed' | 'open'): string {
  const h = createHash('sha256').update(`copy-week:${restaurantId}:${sourceShiftId}:${weekStart}:${mode}`).digest('hex');
  const variant = ((parseInt(h[16]!, 16) & 0x3) | 0x8).toString(16);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-${variant}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}
