// Test-only helpers shared by the availability and hours route tests (real Postgres via createCalendarTestDb).
import { randomUUID } from 'node:crypto';
import type { CalendarTestDb } from '../../test/calendar-test-db';

export const WORKER = '00000000-0000-4000-8000-0000000000e1';
export const OTHER_WORKER = '00000000-0000-4000-8000-0000000000e2';
export const R1 = '00000000-0000-4000-8000-0000000000a1';
export const R2 = '00000000-0000-4000-8000-0000000000a2';
export const R3 = '00000000-0000-4000-8000-0000000000a3';

/** Fixed "now" for every availability test. */
export const NOW = new Date('2027-03-01T12:00:00Z');

type BlockKind = 'SHIFT' | 'RESERVED' | 'IMPORTED_BUSY';

/**
 * Inserts an occupancy block with raw SQL, following the table's CHECK constraints: SHIFT needs restaurant_id and
 * source_id; RESERVED needs restaurant_id and reservation_expires_at (default: far future); IMPORTED_BUSY has no
 * restaurant.
 */
export async function insertBlock(
  t: CalendarTestDb,
  b: { user?: string; kind: BlockKind; start: string; end: string; restaurant?: string | null; expires?: string | null },
): Promise<void> {
  const restaurant = b.restaurant !== undefined ? b.restaurant : b.kind === 'IMPORTED_BUSY' ? null : R1;
  const source = b.kind === 'SHIFT' ? randomUUID() : null;
  const expires = b.expires !== undefined ? b.expires : b.kind === 'RESERVED' ? '2099-01-01T00:00:00Z' : null;
  await t.query(
    `INSERT INTO occupancy_block (id, user_id, start_at, end_at, kind, source_id, restaurant_id, reservation_expires_at)
     VALUES ($1, $2, $3, $4, $5::"OccupancyKind", $6, $7, $8)`,
    [randomUUID(), b.user ?? WORKER, b.start, b.end, b.kind, source, restaurant, expires],
  );
}

export interface OutboxRow {
  type: string;
  aggregate_id: string;
  aggregate_version: number;
  payload: {
    userId: string;
    sharedWith: string[];
    windows: { startAt: string; endAt: string }[];
    ownWindows?: { startAt: string; endAt: string }[];
  };
}

/** Outbox rows in insertion order. */
export async function outboxRows(t: CalendarTestDb): Promise<OutboxRow[]> {
  const res = await t.query(
    `SELECT type, aggregate_id, aggregate_version, payload FROM outbox_event ORDER BY seq`,
  );
  return res.rows as OutboxRow[];
}

export async function resetAvailabilityTables(t: CalendarTestDb): Promise<void> {
  await t.query(
    `DELETE FROM occupancy_block; DELETE FROM availability_rule; DELETE FROM availability_share;
     DELETE FROM availability_state; DELETE FROM outbox_event`,
  );
}

/** Row `i` of a result, failing the test clearly when it is missing. */
export function rowAt<T>(rows: readonly T[], i: number): T {
  const row = rows[i];
  if (row === undefined) throw new Error(`expected a row at index ${i}, found ${rows.length}`);
  return row;
}
