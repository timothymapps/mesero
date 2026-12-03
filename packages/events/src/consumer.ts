import type { EventEnvelope } from '@mesero/contracts';
import type { Db } from './db';

export type ConsumeResult = 'processed' | 'duplicate' | 'stale';

/**
 * Runs `handler` at most once per event id, in one transaction with the bookkeeping:
 * - duplicate delivery (same event id) → 'duplicate', handler not called;
 * - an event whose aggregateVersion is not newer than one already processed for the same
 *   aggregate → 'stale', handler not called (out-of-order delivery is ignored);
 * - if the handler throws, nothing is recorded and the error propagates (the bus retries).
 */
export async function consumeOnce<Tx>(
  db: Db<Tx>,
  event: EventEnvelope,
  handler: (tx: Tx, event: EventEnvelope) => Promise<void>,
): Promise<ConsumeResult> {
  return db.transaction(async (tx) => {
    const sql = db.sql(tx);
    // Serialize consumers of the same aggregate so the version check is race-free.
    await sql.query(`SELECT pg_advisory_xact_lock(hashtext('mesero.consume:' || $1::text)) IS NULL AS x`, [
      event.aggregateId,
    ]);
    const inserted = await sql.query<{ event_id: string }>(
      `INSERT INTO processed_event (event_id, aggregate_id, aggregate_version)
       VALUES ($1, $2, $3)
       ON CONFLICT (event_id) DO NOTHING
       RETURNING event_id`,
      [event.id, event.aggregateId, event.aggregateVersion],
    );
    if (inserted.length === 0) return 'duplicate';

    const [prev] = await sql.query<{ v: number | null }>(
      `SELECT max(aggregate_version) AS v FROM processed_event WHERE aggregate_id = $1 AND event_id <> $2`,
      [event.aggregateId, event.id],
    );
    // The row stays recorded, so a redelivery of a stale event is a cheap 'duplicate'.
    if (prev?.v !== null && prev?.v !== undefined && Number(prev.v) >= event.aggregateVersion) return 'stale';

    await handler(tx, event);
    return 'processed';
  });
}
