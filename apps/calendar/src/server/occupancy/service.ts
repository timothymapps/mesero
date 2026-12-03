// Occupancy reservations (T401): the cross-restaurant double-booking guard. docs/plan/api.md "Calendar".
//
// Every write for a person takes the same per-person advisory lock as ICS imports
// (`calendar.user:<userId>`), so a reservation and an import never interleave. The database exclusion
// constraint (001_occupancy_constraints_manual) is the final guard for SHIFT/RESERVED overlaps;
// IMPORTED_BUSY is outside it and checked here under the lock.
//
// Reservations past `reservation_expires_at` are ignored: the reserve path deletes the person's expired
// reservations before inserting, and /api/internal/occupancy/expire purges the rest.
// OCCUPIED never says what, where or with whom.
import { enqueue, prismaTx } from '@mesero/events';
import type { CheckManyBody, CheckManyDto, ReservationDto, ReserveOccupancyBody } from '@mesero/contracts';
import type { OccupancyBlock } from '../../generated/prisma/client';
import { calendarTx, type CalendarTx } from '../../lib/tx';
import { CalendarError, isUniqueViolation, pgCode } from '../errors';

export interface OccupancyDeps {
  prisma: Parameters<typeof calendarTx>[0];
  now: () => Date;
  /** Default TTL when the caller does not send one (RESERVATION_TTL_SECONDS). Capped at 600. */
  defaultTtlSeconds: number;
}

/** The caller as the token says: the restaurant (tenant) the reservation is made for. */
export interface Caller {
  tenantId: string;
}

export const MAX_TTL_SECONDS = 600;

/** Same key as the ICS import (T402). Serialises all occupancy writes for one person. */
export async function lockPerson(tx: CalendarTx, userId: string): Promise<void> {
  await tx.$executeRawUnsafe(`SELECT pg_advisory_xact_lock(hashtext('calendar.user:' || $1))`, userId);
}

const rangeOf = (b: Pick<OccupancyBlock, 'startAt' | 'endAt'>) => ({
  startAt: b.startAt.toISOString(),
  endAt: b.endAt.toISOString(),
});

async function emit(
  tx: CalendarTx,
  type: 'calendar.occupancy.reserved' | 'calendar.occupancy.released',
  block: OccupancyBlock,
  version: number,
): Promise<void> {
  await enqueue(prismaTx(tx), {
    type,
    aggregateId: block.id,
    aggregateVersion: version,
    ...(block.restaurantId ? { tenantId: block.restaurantId } : {}),
    data: { userId: block.userId, range: rangeOf(block), reservationId: block.id },
  });
}

/** Deletes the person's expired reservations so they neither block nor linger. Emits `released`. */
async function dropExpired(tx: CalendarTx, userId: string, now: Date): Promise<void> {
  const expired = await tx.occupancyBlock.findMany({
    where: { userId, kind: 'RESERVED', reservationExpiresAt: { lte: now } },
  });
  if (expired.length === 0) return;
  await tx.occupancyBlock.deleteMany({ where: { id: { in: expired.map((b) => b.id) } } });
  for (const b of expired) await emit(tx, 'calendar.occupancy.released', b, 2);
}

const scopedKey = (caller: Caller, key: string) => `${caller.tenantId}:${key}`;

const sameRequest = (b: OccupancyBlock, body: ReserveOccupancyBody) =>
  b.userId === body.userId &&
  b.restaurantId === body.restaurantId &&
  b.startAt.getTime() === new Date(body.startAt).getTime() &&
  b.endAt.getTime() === new Date(body.endAt).getTime();

const toDto = (b: OccupancyBlock): ReservationDto => ({
  reservationId: b.id,
  // A committed block has no expiry; a replay after commit reports the time it was created.
  expiresAt: (b.reservationExpiresAt ?? b.createdAt).toISOString(),
});

/**
 * Reserve `[startAt, endAt)` for a person on behalf of the caller's restaurant.
 * Idempotent per (restaurant, Idempotency-Key): the same request returns the same reservation (`replayed`);
 * a different request with that key is 409 IDEMPOTENCY_CONFLICT.
 */
export async function reserve(
  deps: OccupancyDeps,
  caller: Caller,
  body: ReserveOccupancyBody,
  idempotencyKey: string,
): Promise<{ reservation: ReservationDto; replayed: boolean }> {
  if (body.restaurantId !== caller.tenantId) throw new CalendarError('FORBIDDEN_TENANT');
  const key = scopedKey(caller, idempotencyKey);
  const startAt = new Date(body.startAt);
  const endAt = new Date(body.endAt);
  const ttl = Math.min(body.ttlSeconds ?? deps.defaultTtlSeconds, MAX_TTL_SECONDS);

  try {
    return await calendarTx(deps.prisma, async (tx) => {
      await lockPerson(tx, body.userId);
      const now = deps.now();

      const prior = await tx.occupancyBlock.findUnique({ where: { idempotencyKey: key } });
      if (prior) {
        if (!sameRequest(prior, body)) throw new CalendarError('IDEMPOTENCY_CONFLICT');
        const live = prior.kind === 'SHIFT' || (prior.reservationExpiresAt?.getTime() ?? 0) > now.getTime();
        if (live) return { reservation: toDto(prior), replayed: true };
        // Expired: the old reservation no longer holds the time; drop it and reserve afresh under the key.
      }

      await dropExpired(tx, body.userId, now);

      const busy = await tx.occupancyBlock.findFirst({
        where: { userId: body.userId, kind: 'IMPORTED_BUSY', startAt: { lt: endAt }, endAt: { gt: startAt } },
        select: { id: true },
      });
      if (busy) throw new CalendarError('OCCUPIED');

      let sourceId: string | null = null;
      let replacesBlockId: string | null = null;
      if (body.replacesReservationId) {
        const old = await tx.occupancyBlock.findUnique({ where: { id: body.replacesReservationId } });
        // Only the caller's own live block for the same person can be replaced; anything else is ignored
        // rather than explained (no hints about other restaurants' blocks).
        if (old && old.userId === body.userId && old.restaurantId === caller.tenantId && old.kind !== 'IMPORTED_BUSY') {
          sourceId = old.sourceId ?? old.id;
          replacesBlockId = old.id;
        } else {
          throw new CalendarError('UNPROCESSABLE', 'replacesReservationId is not a block of this restaurant and person');
        }
      }

      const created = await tx.occupancyBlock.create({
        data: {
          userId: body.userId,
          startAt,
          endAt,
          kind: 'RESERVED',
          restaurantId: caller.tenantId,
          sourceId,
          replacesBlockId,
          reservationExpiresAt: new Date(now.getTime() + ttl * 1000),
          idempotencyKey: key,
        },
      });
      await emit(tx, 'calendar.occupancy.reserved', created, 1);
      return { reservation: toDto(created), replayed: false };
    });
  } catch (e) {
    throw mapDbError(e);
  }
}

function mapDbError(e: unknown): unknown {
  if (e instanceof CalendarError) return e;
  if (pgCode(e) === '23P01') return new CalendarError('OCCUPIED');
  // Same Idempotency-Key used concurrently for another person (different lock): the key is taken.
  if (isUniqueViolation(e)) return new CalendarError('IDEMPOTENCY_CONFLICT');
  return e;
}

/** Turns a live reservation of the caller into the SHIFT block for `shiftId`. Idempotent. */
export async function commit(deps: OccupancyDeps, caller: Caller, reservationId: string, shiftId: string): Promise<void> {
  const block = await deps.prisma.occupancyBlock.findUnique({ where: { id: reservationId } });
  if (!block || block.restaurantId !== caller.tenantId || block.kind === 'IMPORTED_BUSY') {
    throw new CalendarError('NOT_FOUND');
  }
  try {
    await calendarTx(deps.prisma, async (tx) => {
      await lockPerson(tx, block.userId);
      const b = await tx.occupancyBlock.findUnique({ where: { id: reservationId } });
      if (!b) throw new CalendarError('NOT_FOUND');
      if (b.kind === 'SHIFT') {
        if (b.sourceId === shiftId) return; // already committed for this shift
        throw new CalendarError('CONFLICT', 'reservation already committed');
      }
      if ((b.reservationExpiresAt?.getTime() ?? 0) <= deps.now().getTime()) {
        throw new CalendarError('CONFLICT', 'reservation expired');
      }
      // One SHIFT block per shift: drop any other block of this shift in this restaurant (e.g. the previous
      // person's after a reassignment, or one the event path created before this commit arrived).
      await tx.occupancyBlock.deleteMany({
        where: { kind: 'SHIFT', sourceId: shiftId, restaurantId: caller.tenantId, id: { not: b.id } },
      });
      if (b.replacesBlockId) {
        await tx.occupancyBlock.deleteMany({
          where: { id: b.replacesBlockId, userId: b.userId, restaurantId: caller.tenantId },
        });
      }
      await tx.occupancyBlock.update({
        where: { id: b.id },
        data: { kind: 'SHIFT', sourceId: shiftId, reservationExpiresAt: null, replacesBlockId: null },
      });
    });
  } catch (e) {
    throw mapDbError(e);
  }
}

/**
 * Releases a reservation or SHIFT block of the caller's restaurant. Idempotent: unknown ids and other
 * restaurants' blocks are a silent no-op (nothing to reveal, nothing to change).
 */
export async function release(deps: OccupancyDeps, caller: Caller, reservationId: string): Promise<void> {
  const block = await deps.prisma.occupancyBlock.findUnique({ where: { id: reservationId } });
  if (!block || block.restaurantId !== caller.tenantId || block.kind === 'IMPORTED_BUSY') return;
  await calendarTx(deps.prisma, async (tx) => {
    await lockPerson(tx, block.userId);
    const deleted = await tx.occupancyBlock.deleteMany({ where: { id: block.id, restaurantId: caller.tenantId } });
    if (deleted.count > 0) await emit(tx, 'calendar.occupancy.released', block, 2);
  });
}

/** Free/busy only, no reasons. Busy = SHIFT, live RESERVED or IMPORTED_BUSY overlapping the range. */
export async function checkMany(deps: OccupancyDeps, body: CheckManyBody): Promise<CheckManyDto> {
  const now = deps.now();
  const results: CheckManyDto = [];
  for (const item of body.items) {
    const startAt = new Date(item.startAt);
    const endAt = new Date(item.endAt);
    const hit = await deps.prisma.occupancyBlock.findFirst({
      where: {
        userId: item.userId,
        startAt: { lt: endAt },
        endAt: { gt: startAt },
        OR: [{ kind: { in: ['SHIFT', 'IMPORTED_BUSY'] } }, { kind: 'RESERVED', reservationExpiresAt: { gt: now } }],
      },
      select: { id: true },
    });
    results.push({ userId: item.userId, free: !hit });
  }
  return results;
}

/** Purges expired reservations (scheduled). Emits `released` for each. Returns how many were purged. */
export async function expireReservations(deps: OccupancyDeps, batch = 500): Promise<number> {
  const now = deps.now();
  const users = await deps.prisma.occupancyBlock.findMany({
    where: { kind: 'RESERVED', reservationExpiresAt: { lte: now } },
    select: { userId: true },
    distinct: ['userId'],
    take: batch,
  });
  let purged = 0;
  for (const { userId } of users) {
    await calendarTx(deps.prisma, async (tx) => {
      await lockPerson(tx, userId);
      const before = await tx.occupancyBlock.count({
        where: { userId, kind: 'RESERVED', reservationExpiresAt: { lte: now } },
      });
      await dropExpired(tx, userId, now);
      purged += before;
    });
  }
  return purged;
}
