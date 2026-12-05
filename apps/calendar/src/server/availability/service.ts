// Availability rules, sharing and the windows a restaurant may see (T403).
// Every write that changes what others can see emits calendar.availability.updated in the same transaction.
// The event carries the worker's stated windows only: occupancy (imported or scheduled) never leaves Calendar.
import type { AvailabilityRuleInput, AvailabilityWindowsDto, MyAvailabilityDto, TeamAvailabilityDto } from '@mesero/contracts';
import { enqueue, prismaTx } from '@mesero/events';
import type { PrismaClient } from '../../generated/prisma/client';
import { CalendarError } from '../errors';
import { calendarTx, type CalendarTx } from '../../lib/tx';
import { lockPerson } from '../occupancy/service';
import { DEFAULT_TIME_ZONE, MS_PER_DAY, isValidTimeZone } from '../hours/zone';
import type { AvailabilityDeps } from './deps';
import { expandRules, mergeIntervals, toTimeRange, subtractIntervals, type Interval, type Rule } from './expand';

/** Published windows look this far ahead, and at most this many are sent. */
// Covers the scheduling horizon (T1503: 3 calendar months ahead, at most 92 days, plus a day of margin).
export const PUBLISH_HORIZON_DAYS = 93;
export const MAX_PUBLISHED_WINDOWS = 500;
/** A requested range may span at most this many days. */
export const MAX_QUERY_RANGE_DAYS = 62;

type RuleRow = {
  kind: 'WEEKLY' | 'ONE_OFF';
  weekday: number | null;
  startMinute: number | null;
  endMinute: number | null;
  startAt: Date | null;
  endAt: Date | null;
  timezone: string;
};

/** A stored rule as expansion input. The DB constraint guarantees the nullable columns are set. */
function toRule(r: RuleRow): Rule {
  if (r.kind === 'WEEKLY') {
    if (r.weekday === null || r.startMinute === null || r.endMinute === null) throw new Error('weekly rule is incomplete');
    return { kind: 'WEEKLY', weekday: r.weekday, startMinute: r.startMinute, endMinute: r.endMinute, timezone: r.timezone };
  }
  if (!r.startAt || !r.endAt) throw new Error('one-off rule is incomplete');
  return { kind: 'ONE_OFF', startAt: r.startAt, endAt: r.endAt };
}

/** Reads the rules of a user as expansion input. */
async function loadRules(db: Pick<CalendarTx, 'availabilityRule'>, userId: string): Promise<Rule[]> {
  const rows = (await db.availabilityRule.findMany({ where: { userId } })) as RuleRow[];
  return rows.map(toRule);
}

/** Canonical order, so GET and PUT answer the same list: weekly rules by weekday and start, then one-offs by start. */
function rulesToDto(rows: RuleRow[]): AvailabilityRuleInput[] {
  const weekly = rows
    .filter((r) => r.kind === 'WEEKLY')
    .sort((a, b) => (a.weekday ?? 0) - (b.weekday ?? 0) || (a.startMinute ?? 0) - (b.startMinute ?? 0) || (a.endMinute ?? 0) - (b.endMinute ?? 0));
  const oneOff = rows
    .filter((r) => r.kind === 'ONE_OFF')
    .sort((a, b) => (a.startAt?.getTime() ?? 0) - (b.startAt?.getTime() ?? 0));
  return [
    ...weekly.map(
      (r): AvailabilityRuleInput => ({
        kind: 'WEEKLY',
        weekday: r.weekday as number,
        startMinute: r.startMinute as number,
        endMinute: r.endMinute as number,
        timezone: r.timezone,
      }),
    ),
    ...oneOff.map(
      (r): AvailabilityRuleInput => ({
        kind: 'ONE_OFF',
        startAt: (r.startAt as Date).toISOString(),
        endAt: (r.endAt as Date).toISOString(),
      }),
    ),
  ];
}

async function sharedWithOf(db: Pick<CalendarTx, 'availabilityShare'>, userId: string): Promise<string[]> {
  const rows = await db.availabilityShare.findMany({ where: { userId }, select: { restaurantId: true } });
  return rows.map((r) => r.restaurantId).sort();
}

async function myAvailability(db: Pick<CalendarTx, 'availabilityRule' | 'availabilityShare'>, userId: string): Promise<MyAvailabilityDto> {
  const rows = (await db.availabilityRule.findMany({ where: { userId } })) as RuleRow[];
  return { rules: rulesToDto(rows), sharedWith: await sharedWithOf(db, userId) };
}

/**
 * Bumps the user's availability version and enqueues calendar.availability.updated with the windows the
 * worker states for the next PUBLISH_HORIZON_DAYS (as `windows` for the shared restaurants and as `ownWindows`
 * for the worker's own view). Runs inside the caller's transaction.
 */
async function publishAvailability(tx: CalendarTx, userId: string, now: Date): Promise<void> {
  const state = await tx.availabilityState.upsert({
    where: { userId },
    create: { userId, version: 1 },
    update: { version: { increment: 1 } },
    select: { version: true },
  });
  const rules = await loadRules(tx, userId);
  const horizonEnd = new Date(now.getTime() + PUBLISH_HORIZON_DAYS * MS_PER_DAY);
  const windows = expandRules(rules, { from: now, to: horizonEnd })
    .slice(0, MAX_PUBLISHED_WINDOWS)
    .map(toTimeRange);
  await enqueue(prismaTx(tx), {
    type: 'calendar.availability.updated',
    aggregateId: userId,
    aggregateVersion: state.version,
    // ownWindows (T1400): the same stated windows, sent even when nothing is shared, so the worker's own gig
    // recommendations can use them. Marketplace never shows them to a restaurant.
    data: { userId, sharedWith: await sharedWithOf(tx, userId), windows, ownWindows: windows },
  });
}

/** Checks each WEEKLY zone is a real IANA name. Field paths point at the offending rule. */
function validateRuleZones(rules: readonly AvailabilityRuleInput[]): void {
  const fields: Record<string, string> = {};
  rules.forEach((r, i) => {
    if (r.kind === 'WEEKLY' && !isValidTimeZone(r.timezone ?? DEFAULT_TIME_ZONE)) {
      fields[`rules.${i}.timezone`] = 'must be a valid IANA time zone';
    }
  });
  if (Object.keys(fields).length) throw new CalendarError('VALIDATION', 'invalid time zone', fields);
}

/** GET /availability/me. */
export async function getMyAvailability(prisma: PrismaClient, userId: string): Promise<MyAvailabilityDto> {
  return myAvailability(prisma, userId);
}

/** PUT /availability/me: replaces every rule of the user in one transaction. */
export async function replaceMyRules(
  deps: AvailabilityDeps,
  userId: string,
  input: { rules: AvailabilityRuleInput[] },
): Promise<MyAvailabilityDto> {
  validateRuleZones(input.rules);
  return calendarTx(deps.prisma, async (tx) => {
    await lockPerson(tx, userId); // serialises this person's writes (first-time upserts cannot race)
    await tx.availabilityRule.deleteMany({ where: { userId } });
    await tx.availabilityRule.createMany({
      data: input.rules.map((r) =>
        r.kind === 'WEEKLY'
          ? {
              userId,
              kind: 'WEEKLY' as const,
              weekday: r.weekday,
              startMinute: r.startMinute,
              endMinute: r.endMinute,
              timezone: r.timezone ?? DEFAULT_TIME_ZONE,
            }
          : { userId, kind: 'ONE_OFF' as const, startAt: new Date(r.startAt), endAt: new Date(r.endAt) },
      ),
    });
    await publishAvailability(tx, userId, deps.now());
    return myAvailability(tx, userId);
  });
}

/** PUT /availability/shares/{restaurantId}. Idempotent. */
export async function shareAvailability(deps: AvailabilityDeps, userId: string, restaurantId: string): Promise<void> {
  await calendarTx(deps.prisma, async (tx) => {
    await lockPerson(tx, userId);
    await tx.availabilityShare.upsert({
      where: { userId_restaurantId: { userId, restaurantId } },
      create: { userId, restaurantId },
      update: {},
    });
    await publishAvailability(tx, userId, deps.now());
  });
}

/** DELETE /availability/shares/{restaurantId}. Idempotent. */
export async function unshareAvailability(deps: AvailabilityDeps, userId: string, restaurantId: string): Promise<void> {
  await calendarTx(deps.prisma, async (tx) => {
    await lockPerson(tx, userId);
    await tx.availabilityShare.deleteMany({ where: { userId, restaurantId } });
    await publishAvailability(tx, userId, deps.now());
  });
}

export interface WindowsQuery {
  userId: string;
  restaurantId: string;
  from: Date;
  to: Date;
  freeOnly?: boolean;
}

/**
 * GET /availability. The caller has already checked the token's tenant. The restaurant must have been shared
 * with; otherwise 403 FORBIDDEN, which does not reveal anything about the person's schedule.
 * With freeOnly, SHIFT, live RESERVED and IMPORTED_BUSY blocks are subtracted. The answer never says why.
 */
export async function availabilityWindows(deps: AvailabilityDeps, q: WindowsQuery): Promise<AvailabilityWindowsDto> {
  const span = q.to.getTime() - q.from.getTime();
  if (span <= 0) throw new CalendarError('VALIDATION', 'to must be after from', { to: 'must be after from' });
  if (span > MAX_QUERY_RANGE_DAYS * MS_PER_DAY) {
    throw new CalendarError('VALIDATION', `range may span at most ${MAX_QUERY_RANGE_DAYS} days`, { to: 'range too long' });
  }
  const { prisma } = deps;
  const share = await prisma.availabilityShare.findUnique({
    where: { userId_restaurantId: { userId: q.userId, restaurantId: q.restaurantId } },
    select: { userId: true },
  });
  if (!share) throw new CalendarError('FORBIDDEN', 'availability is not shared with this restaurant');

  const rules = await loadRules(prisma, q.userId);
  let intervals: Interval[] = expandRules(rules, { from: q.from, to: q.to });
  if (q.freeOnly) {
    const now = deps.now();
    const busy = await prisma.occupancyBlock.findMany({
      where: {
        userId: q.userId,
        startAt: { lt: q.to },
        endAt: { gt: q.from },
        OR: [
          { kind: 'SHIFT' },
          { kind: 'IMPORTED_BUSY' },
          { kind: 'RESERVED', reservationExpiresAt: { gt: now } },
        ],
      },
      select: { startAt: true, endAt: true },
    });
    intervals = subtractIntervals(
      intervals,
      busy.map((b) => ({ start: b.startAt.getTime(), end: b.endAt.getTime() })),
    );
  }
  return { windows: intervals.map(toTimeRange) };
}

export interface TeamQuery {
  /** The token's restaurant (the caller checked it). */
  restaurantId: string;
  userIds: readonly string[];
  from: Date;
  to: Date;
}

/**
 * POST /availability/team (T1600): for the owner's board, each listed person's stated windows in the range and the
 * time they are busy elsewhere, only for people who shared their availability with this restaurant. Everyone else
 * gets `shared: false` and empty lists: the same answer whether they exist, have rules or shared elsewhere.
 * `busy` leaves out this restaurant's own blocks (those are the board's shifts), is merged, and says nothing about
 * what or where. People come back in request order, each once.
 */
export async function teamAvailability(deps: AvailabilityDeps, q: TeamQuery): Promise<TeamAvailabilityDto> {
  const span = q.to.getTime() - q.from.getTime();
  if (span <= 0) throw new CalendarError('VALIDATION', 'to must be after from', { endAt: 'must be after startAt' });
  if (span > MAX_QUERY_RANGE_DAYS * MS_PER_DAY) {
    throw new CalendarError('VALIDATION', `range may span at most ${MAX_QUERY_RANGE_DAYS} days`, { endAt: 'range too long' });
  }
  const userIds = [...new Set(q.userIds)];
  const { prisma } = deps;
  const shares = await prisma.availabilityShare.findMany({
    where: { restaurantId: q.restaurantId, userId: { in: userIds } },
    select: { userId: true },
  });
  const shared = new Set(shares.map((s) => s.userId));
  const sharedIds = userIds.filter((u) => shared.has(u));

  const rules = new Map<string, Rule[]>();
  const busy = new Map<string, Interval[]>();
  if (sharedIds.length > 0) {
    const rows = (await prisma.availabilityRule.findMany({ where: { userId: { in: sharedIds } } })) as (RuleRow & {
      userId: string;
    })[];
    for (const r of rows) rules.set(r.userId, [...(rules.get(r.userId) ?? []), toRule(r)]);
    const now = deps.now();
    const blocks = await prisma.occupancyBlock.findMany({
      where: {
        userId: { in: sharedIds },
        startAt: { lt: q.to },
        endAt: { gt: q.from },
        AND: [
          { OR: [{ kind: 'SHIFT' }, { kind: 'IMPORTED_BUSY' }, { kind: 'RESERVED', reservationExpiresAt: { gt: now } }] },
          // IMPORTED_BUSY has no restaurant: `not` alone would drop it (SQL NULL), hence the explicit null branch.
          { OR: [{ restaurantId: null }, { restaurantId: { not: q.restaurantId } }] },
        ],
      },
      select: { userId: true, startAt: true, endAt: true },
    });
    const from = q.from.getTime();
    const to = q.to.getTime();
    for (const b of blocks) {
      const piece = { start: Math.max(b.startAt.getTime(), from), end: Math.min(b.endAt.getTime(), to) };
      busy.set(b.userId, [...(busy.get(b.userId) ?? []), piece]);
    }
  }

  return {
    people: userIds.map((userId) =>
      shared.has(userId)
        ? {
            userId,
            shared: true,
            windows: expandRules(rules.get(userId) ?? [], { from: q.from, to: q.to }).map(toTimeRange),
            busy: mergeIntervals(busy.get(userId) ?? []).map(toTimeRange),
          }
        : { userId, shared: false, windows: [], busy: [] },
    ),
  };
}
