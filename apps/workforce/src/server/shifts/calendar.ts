// Calendar occupancy client used by the assign saga (docs/plan/api.md "Calendar"):
//   reserve → local update → commit, and release to compensate.
// apps/calendar does not exist yet (M4), so the service depends on this interface and the app wires an
// implementation. `InMemoryCalendar` is the typed stub used until then and in tests.
import { randomUUID } from 'node:crypto';

export interface ReserveInput {
  userId: string;
  restaurantId: string;
  startAt: Date;
  endAt: Date;
  /** ≤ 600 per the Calendar contract. */
  ttlSeconds?: number;
  /** Moving a staffed shift: its current block does not count as a conflict; released on commit. */
  replacesReservationId?: string;
}

export interface Reservation {
  reservationId: string;
  expiresAt: Date;
}

/** The worker is busy in that window (Calendar returns 409 OCCUPIED with no detail). */
export class OccupiedError extends Error {
  constructor() {
    super('OCCUPIED');
    this.name = 'OccupiedError';
  }
}

export interface CalendarClient {
  /** Same idempotency key → same reservation. Throws OccupiedError when the window is taken. */
  reserve(input: ReserveInput, idempotencyKey: string): Promise<Reservation>;
  /** Turns the reservation into a SHIFT block. */
  commit(reservationId: string, shiftId: string): Promise<void>;
  /** Idempotent; unknown ids are ignored. */
  release(reservationId: string): Promise<void>;
}

interface Block {
  userId: string;
  startAt: Date;
  endAt: Date;
  expiresAt: Date | null; // null once committed
  shiftId: string | null;
  replaces?: string;
}

/** In-process stub with the real contract's semantics (half-open ranges, TTL, idempotent reserve/release). */
export class InMemoryCalendar implements CalendarClient {
  readonly blocks = new Map<string, Block>();
  private readonly byKey = new Map<string, string>();
  /** Test hooks. */
  failNextCommit = 0;

  constructor(private readonly now: () => Date = () => new Date()) {}

  async reserve(input: ReserveInput, idempotencyKey: string): Promise<Reservation> {
    const existing = this.byKey.get(idempotencyKey);
    const prior = existing ? this.blocks.get(existing) : undefined;
    if (existing && prior) return { reservationId: existing, expiresAt: prior.expiresAt ?? this.now() };
    const now = this.now();
    for (const [id, b] of this.blocks) {
      if (id === input.replacesReservationId) continue;
      const live = b.expiresAt === null || b.expiresAt > now;
      if (live && b.userId === input.userId && b.startAt < input.endAt && input.startAt < b.endAt) {
        throw new OccupiedError();
      }
    }
    const reservationId = randomUUID();
    const expiresAt = new Date(now.getTime() + Math.min(input.ttlSeconds ?? 120, 600) * 1000);
    this.blocks.set(reservationId, {
      userId: input.userId,
      startAt: input.startAt,
      endAt: input.endAt,
      expiresAt,
      shiftId: null,
      ...(input.replacesReservationId ? { replaces: input.replacesReservationId } : {}),
    });
    this.byKey.set(idempotencyKey, reservationId);
    return { reservationId, expiresAt };
  }

  async commit(reservationId: string, shiftId: string): Promise<void> {
    if (this.failNextCommit > 0) {
      this.failNextCommit--;
      throw new Error('calendar unavailable');
    }
    const b = this.blocks.get(reservationId);
    if (!b) throw new Error('unknown reservation');
    b.expiresAt = null;
    b.shiftId = shiftId;
    if (b.replaces) this.blocks.delete(b.replaces);
  }

  async release(reservationId: string): Promise<void> {
    this.blocks.delete(reservationId);
  }

  committedFor(shiftId: string): Block[] {
    return [...this.blocks.values()].filter((b) => b.shiftId === shiftId && b.expiresAt === null);
  }
}
