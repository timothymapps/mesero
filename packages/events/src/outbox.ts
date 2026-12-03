import { randomUUID } from 'node:crypto';
import {
  EVENT_PAYLOADS,
  UnknownEventTypeError,
  type EventEnvelope,
  type EventPayload,
  type EventType,
} from '@mesero/contracts';
import type { EventBus } from './bus';
import { toIso, type Db, type SqlTx } from './db';

export interface NewEvent<T extends EventType> {
  type: T;
  aggregateId: string;
  /** The aggregate's version AFTER this change. Consumers ignore non-newer versions. */
  aggregateVersion: number;
  tenantId?: string;
  data: EventPayload<T>;
  schemaVersion?: number;
}

/**
 * Writes an event to the outbox inside the caller's transaction, so the event exists
 * if and only if the state change commits. The payload is validated against the contract.
 */
export async function enqueue<T extends EventType>(tx: SqlTx, event: NewEvent<T>): Promise<EventEnvelope> {
  if (!Object.prototype.hasOwnProperty.call(EVENT_PAYLOADS, event.type)) {
    throw new UnknownEventTypeError(event.type);
  }
  if (!Number.isInteger(event.aggregateVersion) || event.aggregateVersion < 0) {
    throw new RangeError('aggregateVersion must be a non-negative integer');
  }
  const data = EVENT_PAYLOADS[event.type].parse(event.data);
  const id = randomUUID();
  const rows = await tx.query<{ occurred_at: unknown }>(
    `INSERT INTO outbox_event (id, type, schema_version, tenant_id, aggregate_id, aggregate_version, payload)
     VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)
     RETURNING occurred_at`,
    [
      id,
      event.type,
      event.schemaVersion ?? 1,
      event.tenantId ?? null,
      event.aggregateId,
      event.aggregateVersion,
      JSON.stringify(data),
    ],
  );
  return {
    id,
    type: event.type,
    schemaVersion: event.schemaVersion ?? 1,
    occurredAt: toIso(rows[0]?.occurred_at),
    ...(event.tenantId ? { tenantId: event.tenantId } : {}),
    aggregateId: event.aggregateId,
    aggregateVersion: event.aggregateVersion,
    data,
  };
}

export interface DrainResult {
  /** False when another drain held the lock; nothing was done. */
  ran: boolean;
  published: number;
  failed: number;
  /** Events skipped because an earlier event of the same aggregate failed in this run. */
  deferred: number;
}

interface OutboxRow {
  id: string;
  type: string;
  schema_version: number;
  tenant_id: string | null;
  aggregate_id: string;
  aggregate_version: number;
  payload: unknown;
  occurred_at: unknown;
}

export function rowToEnvelope(row: OutboxRow): EventEnvelope {
  return {
    id: row.id,
    type: row.type,
    schemaVersion: Number(row.schema_version),
    occurredAt: toIso(row.occurred_at),
    ...(row.tenant_id ? { tenantId: row.tenant_id } : {}),
    aggregateId: row.aggregate_id,
    aggregateVersion: Number(row.aggregate_version),
    data: row.payload,
  };
}

/**
 * Publishes unpublished outbox rows in insertion order (`seq`; events written in one transaction
 * share `occurred_at`, so the timestamp cannot order them).
 * - One drain per schema at a time (transaction-scoped advisory lock), so no row is published twice
 *   by concurrent drains.
 * - Per-aggregate order: if publishing an event fails, later events of the same aggregate are
 *   deferred to the next run.
 * - Publishing happens inside the transaction; a crash after publish but before commit causes a
 *   re-publish, which consumers absorb (at-least-once + consumeOnce).
 */
export async function drainOutbox<Tx>(opts: { db: Db<Tx>; bus: EventBus; batch?: number }): Promise<DrainResult> {
  const batch = Math.min(Math.max(opts.batch ?? 100, 1), 1000);
  return opts.db.transaction(async (tx) => {
    const sql = opts.db.sql(tx);
    const [lock] = await sql.query<{ locked: boolean }>(
      `SELECT pg_try_advisory_xact_lock(hashtext('mesero.outbox_drain:' || current_schema())) AS locked`,
    );
    if (!lock?.locked) return { ran: false, published: 0, failed: 0, deferred: 0 };

    const rows = await sql.query<OutboxRow>(
      `SELECT id, type, schema_version, tenant_id, aggregate_id, aggregate_version, payload, occurred_at
         FROM outbox_event
        WHERE published_at IS NULL
        ORDER BY seq
        LIMIT $1`,
      [batch],
    );

    const blocked = new Set<string>();
    const done: string[] = [];
    const failedIds: string[] = [];
    let deferred = 0;
    for (const row of rows) {
      if (blocked.has(row.aggregate_id)) {
        deferred++;
        continue;
      }
      try {
        await opts.bus.publish(rowToEnvelope(row));
        done.push(row.id);
      } catch {
        blocked.add(row.aggregate_id);
        failedIds.push(row.id);
      }
    }
    if (done.length > 0) {
      await sql.query(`UPDATE outbox_event SET published_at = now() WHERE id = ANY($1::text[]) RETURNING id`, [done]);
    }
    if (failedIds.length > 0) {
      await sql.query(`UPDATE outbox_event SET attempts = attempts + 1 WHERE id = ANY($1::text[]) RETURNING id`, [
        failedIds,
      ]);
    }
    return { ran: true, published: done.length, failed: failedIds.length, deferred };
  });
}
