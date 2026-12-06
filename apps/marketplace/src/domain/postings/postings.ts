// Postings (T607): a gap the restaurant wants filled, backed by an open GIG shift in Workforce.
//
// create: tenant check → rate floor (422 RATE_BELOW_MINIMUM) → restaurant read model must exist → tip policy =
//   override ?? restaurant default (snapshot; the restaurant's tip note only when the policy is its own) →
//   Workforce creates the open GIG shift (key derived from the request's Idempotency-Key, so a retry reuses it) →
//   Posting + marketplace.posting.created in one transaction. A retry after the shift exists returns the same posting.
// patch: only OPEN, only rate and note (times live in Workforce: cancel and post again). Offers keep their frozen rate.
// cancel: only OPEN with no live match; Workforce shift cancelled first (idempotent), then the posting.
// expire: OPEN postings whose start has passed → EXPIRED (cron route).
// from shift (T1505): an open schedule shift posted as it is (createPostingFromShift); cancel puts it back on the
//   schedule instead of cancelling it. One live posting per shift (partial unique index), so it can be posted again.
// Public gig board: OPEN, future, listed restaurants only; never an address, staff or contact (E29).
import { estimatePay } from '@mesero/pricing';
import { enqueue, prismaTx } from '@mesero/events';
import {
  BEYOND_HORIZON_MESSAGE,
  CreatePostingBody,
  CreatePostingFromShiftBody,
  GigsQuery,
  isBeyondHorizon,
  knownCuisineTypes,
  PatchPostingBody,
  type PositionCode,
  type PostingDto,
  type TipPolicy,
} from '@mesero/contracts';
import type { Posting, PrismaClient, RestaurantPublic } from '../../generated/prisma/client';
import { marketplaceTx, type MarketplaceTx } from '../../lib/tx';
import type { WorkforceGateway } from '../../lib/workforce-http';
import { shiftKeyFor } from '../../lib/workforce-http';
import { MarketplaceError, parseInput, isUniqueViolation } from '../../server/errors';

export interface PostingActor {
  userId: string;
  tenantId: string | undefined;
}

export interface PostingDeps {
  prisma: PrismaClient;
  workforce: (actor: { userId: string; tenantId: string }) => WorkforceGateway;
  minHourlyRateCents: number;
  now: () => Date;
}

export const GIGS_PAGE_LIMIT = 50;
const LIVE_MATCH = ['RESERVING', 'CONFIRMED', 'COMPLETED', 'PAID'] as const;

type PostingWithRestaurant = Posting & { restaurant: RestaurantPublic };

/** Public/owner DTO. Built by explicit picking from the posting and the restaurant read model. */
export function toPostingDto(p: Posting, r: RestaurantPublic): PostingDto {
  return {
    id: p.id,
    restaurant: {
      id: r.restaurantId,
      name: r.name,
      slug: r.slug,
      description: r.description,
      townCode: r.townCode as PostingDto['restaurant']['townCode'],
      logoUrl: r.logoUrl,
      placePhotoUrls: r.placePhotoUrls,
      menuUrl: r.menuUrl,
      ratingAvg: r.ratingAvg,
      tipPolicy: r.tipPolicy,
      tipNote: r.tipNote,
      cuisineTypes: knownCuisineTypes(r.cuisineTypes),
    },
    positionCode: p.positionCode,
    startAt: p.startAt.toISOString(),
    endAt: p.endAt.toISOString(),
    hourlyRateCents: p.hourlyRateCents,
    estimatedPayCents: estimatePay(p.hourlyRateCents, p.startAt, p.endAt),
    tipPolicy: p.tipPolicy,
    tipNote: p.tipNote,
    note: p.note,
    status: p.status,
  };
}

function requireTenant(actor: PostingActor, restaurantId: string): string {
  if (!actor.tenantId || actor.tenantId !== restaurantId) throw new MarketplaceError('FORBIDDEN_TENANT');
  return actor.tenantId;
}

async function restaurantOf(prisma: PrismaClient | MarketplaceTx, restaurantId: string): Promise<RestaurantPublic> {
  const r = await prisma.restaurantPublic.findUnique({ where: { restaurantId } });
  // Core has not published this restaurant yet (core.restaurant.updated not consumed): nothing to show it with.
  if (!r) throw new MarketplaceError('UNPROCESSABLE', 'restaurant is not available in the marketplace yet');
  return r;
}

function postingEventData(p: Posting, r: RestaurantPublic) {
  return {
    postingId: p.id,
    restaurantId: p.restaurantId,
    positionCode: p.positionCode,
    townCode: r.townCode as PostingDto['restaurant']['townCode'],
    hourlyRateCents: p.hourlyRateCents,
    tipPolicy: p.tipPolicy,
    startAt: p.startAt.toISOString(),
    endAt: p.endAt.toISOString(),
  };
}

export async function createPosting(
  deps: PostingDeps,
  actor: PostingActor,
  input: unknown,
  idempotencyKey: string | undefined,
): Promise<{ status: number; body: PostingDto; replayed?: boolean }> {
  const body = parseInput(CreatePostingBody, input);
  const tenantId = requireTenant(actor, body.restaurantId);
  if (!idempotencyKey) throw new MarketplaceError('VALIDATION', 'Idempotency-Key header is required', { 'idempotency-key': 'required' });
  const floor = Math.max(1, deps.minHourlyRateCents);
  if (body.hourlyRateCents < floor) throw new MarketplaceError('RATE_BELOW_MINIMUM');
  // A failed charge suspends posting until it is settled (T800 default, docs/payments.md §2).
  if ((await deps.prisma.paymentHold.count({ where: { restaurantId: tenantId } })) > 0) {
    throw new MarketplaceError('PAYMENT_REQUIRED', 'a previous charge failed; update the payment method');
  }
  const startAt = new Date(body.startAt);
  const endAt = new Date(body.endAt);
  if (startAt.getTime() <= deps.now().getTime()) throw new MarketplaceError('VALIDATION', 'startAt must be in the future', { startAt: 'past' });
  // Scheduling horizon (T1503): no posting past 3 calendar months (Puerto Rico), checked before Workforce creates the shift.
  if (isBeyondHorizon(startAt, deps.now())) throw new MarketplaceError('BEYOND_HORIZON', BEYOND_HORIZON_MESSAGE);

  const restaurant = await restaurantOf(deps.prisma, body.restaurantId);
  const tipPolicy: TipPolicy = body.tipPolicyOverride ?? restaurant.tipPolicy;
  const tipNote = tipPolicy === restaurant.tipPolicy ? restaurant.tipNote : null;

  const { shiftId } = await deps.workforce({ userId: actor.userId, tenantId }).createGigShift(
    {
      restaurantId: body.restaurantId,
      positionCode: body.positionCode as PositionCode,
      startAt: startAt.toISOString(),
      endAt: endAt.toISOString(),
      hourlyRateCents: body.hourlyRateCents,
      ...(body.note ? { note: body.note } : {}),
    },
    shiftKeyFor(`${actor.userId}:${idempotencyKey}`),
  );

  const existing = await livePostingOf(deps.prisma, shiftId);
  if (existing) return { status: 200, body: toPostingDto(existing, restaurant), replayed: true };

  try {
    const created = await marketplaceTx(deps.prisma, async (tx) => {
      const p = await tx.posting.create({
        data: {
          restaurantId: body.restaurantId,
          shiftId,
          positionCode: body.positionCode as PositionCode,
          startAt,
          endAt,
          hourlyRateCents: body.hourlyRateCents,
          tipPolicy,
          tipNote,
          note: body.note ?? null,
        },
      });
      await enqueue(prismaTx(tx), {
        type: 'marketplace.posting.created',
        aggregateId: p.id,
        aggregateVersion: p.version,
        tenantId: p.restaurantId,
        data: postingEventData(p, restaurant),
      });
      return p;
    });
    return { status: 201, body: toPostingDto(created, restaurant) };
  } catch (e) {
    // A concurrent retry with the same key inserted it first.
    if (isUniqueViolation(e)) {
      const p = await livePostingOf(deps.prisma, shiftId);
      if (p) return { status: 200, body: toPostingDto(p, restaurant), replayed: true };
    }
    throw e;
  }
}

/** The shift's live (OPEN or FILLED) posting: at most one, by the partial unique index posting_one_live_per_shift. */
function livePostingOf(prisma: PrismaClient, shiftId: string): Promise<Posting | null> {
  return prisma.posting.findFirst({ where: { shiftId, status: { in: ['OPEN', 'FILLED'] } } });
}

/**
 * "Publicar como gig" (T1505): post an open schedule shift as it is. Same checks as createPosting (tenant, rate floor,
 * payment hold, restaurant read model); Workforce turns the shift into the gig's shift (refusing staffed, closed,
 * started or beyond-horizon ones), and the posting takes its position and times. No second shift is created, so the
 * booking saga, E17 and the charge flow run on that shift unchanged. Repeating the call returns the live posting.
 * If the posting cannot be stored after Workforce changed the shift, the shift is put back (best effort; a retry
 * converges either way).
 */
export async function createPostingFromShift(
  deps: PostingDeps,
  actor: PostingActor,
  input: unknown,
): Promise<{ status: number; body: PostingDto; replayed?: boolean }> {
  const body = parseInput(CreatePostingFromShiftBody, input);
  const tenantId = requireTenant(actor, body.restaurantId);
  const floor = Math.max(1, deps.minHourlyRateCents);
  if (body.hourlyRateCents < floor) throw new MarketplaceError('RATE_BELOW_MINIMUM');
  if ((await deps.prisma.paymentHold.count({ where: { restaurantId: tenantId } })) > 0) {
    throw new MarketplaceError('PAYMENT_REQUIRED', 'a previous charge failed; update the payment method');
  }
  const restaurant = await restaurantOf(deps.prisma, body.restaurantId);
  const live = await livePostingOf(deps.prisma, body.shiftId);
  if (live) {
    if (live.restaurantId !== tenantId) throw new MarketplaceError('NOT_FOUND');
    return { status: 200, body: toPostingDto(live, restaurant), replayed: true };
  }

  const workforce = deps.workforce({ userId: actor.userId, tenantId });
  const shift = await workforce.postShiftAsGig(body.shiftId, {
    hourlyRateCents: body.hourlyRateCents,
    ...(body.note ? { note: body.note } : {}),
  });
  const startAt = new Date(shift.startAt);
  const endAt = new Date(shift.endAt);
  const tipPolicy: TipPolicy = body.tipPolicyOverride ?? restaurant.tipPolicy;
  const tipNote = tipPolicy === restaurant.tipPolicy ? restaurant.tipNote : null;

  try {
    // Workforce checked these on the shift; checked again here so a posting never breaks the rules on its own.
    if (shift.restaurantId !== tenantId || shift.staffId !== null) throw new MarketplaceError('CONFLICT', 'shift is not open');
    if (startAt.getTime() <= deps.now().getTime()) throw new MarketplaceError('UNPROCESSABLE', 'shift has already started');
    if (isBeyondHorizon(startAt, deps.now())) throw new MarketplaceError('BEYOND_HORIZON', BEYOND_HORIZON_MESSAGE);
    const created = await marketplaceTx(deps.prisma, async (tx) => {
      const p = await tx.posting.create({
        data: {
          restaurantId: tenantId,
          shiftId: shift.id,
          positionCode: shift.positionCode as PositionCode,
          startAt,
          endAt,
          hourlyRateCents: body.hourlyRateCents,
          tipPolicy,
          tipNote,
          note: body.note ?? null,
          fromSchedule: true,
        },
      });
      await enqueue(prismaTx(tx), {
        type: 'marketplace.posting.created',
        aggregateId: p.id,
        aggregateVersion: p.version,
        tenantId: p.restaurantId,
        data: postingEventData(p, restaurant),
      });
      return p;
    });
    return { status: 201, body: toPostingDto(created, restaurant) };
  } catch (e) {
    // A concurrent request for the same shift stored its posting first: that one is the answer.
    if (isUniqueViolation(e)) {
      const p = await livePostingOf(deps.prisma, shift.id);
      if (p) return { status: 200, body: toPostingDto(p, restaurant), replayed: true };
    }
    await workforce.unpostGigShift(shift.id).catch(() => {});
    throw e;
  }
}

async function loadOwned(prisma: PrismaClient | MarketplaceTx, actor: PostingActor, id: string): Promise<Posting> {
  const p = await prisma.posting.findUnique({ where: { id } });
  // Other tenants' postings are indistinguishable from missing ones.
  if (!p || !actor.tenantId || p.restaurantId !== actor.tenantId) throw new MarketplaceError('NOT_FOUND');
  return p;
}

export async function patchPosting(deps: PostingDeps, actor: PostingActor, id: string, input: unknown): Promise<PostingDto> {
  const body = parseInput(PatchPostingBody, input);
  if (body.startAt !== undefined || body.endAt !== undefined) {
    throw new MarketplaceError('UNPROCESSABLE', 'to change the time, cancel the posting and post again');
  }
  if (body.hourlyRateCents !== undefined && body.hourlyRateCents < Math.max(1, deps.minHourlyRateCents)) {
    throw new MarketplaceError('RATE_BELOW_MINIMUM');
  }
  const before = await loadOwned(deps.prisma, actor, id);
  const restaurant = await restaurantOf(deps.prisma, before.restaurantId);
  const updated = await marketplaceTx(deps.prisma, async (tx) => {
    const r = await tx.posting.updateMany({
      where: { id, version: body.version, status: 'OPEN' },
      data: {
        ...(body.hourlyRateCents !== undefined ? { hourlyRateCents: body.hourlyRateCents } : {}),
        ...(body.note !== undefined ? { note: body.note } : {}),
        version: { increment: 1 },
      },
    });
    if (r.count !== 1) {
      throw new MarketplaceError('CONFLICT', before.status !== 'OPEN' ? 'posting is not open' : 'posting was changed; reload');
    }
    return tx.posting.findUniqueOrThrow({ where: { id } });
  });
  return toPostingDto(updated, restaurant);
}

export async function cancelPosting(deps: PostingDeps, actor: PostingActor, id: string): Promise<PostingDto> {
  const before = await loadOwned(deps.prisma, actor, id);
  const restaurant = await restaurantOf(deps.prisma, before.restaurantId);
  if (before.status === 'CANCELLED') return toPostingDto(before, restaurant);
  if (before.status !== 'OPEN') throw new MarketplaceError('CONFLICT', 'posting is not open');
  const live = await deps.prisma.match.count({ where: { shiftId: before.shiftId, status: { in: [...LIVE_MATCH] } } });
  if (live > 0) throw new MarketplaceError('CONFLICT', 'posting has a match');

  // A posted schedule shift (T1505) goes back to the schedule as an open shift; a plain gig shift is cancelled.
  const workforce = deps.workforce({ userId: actor.userId, tenantId: before.restaurantId });
  if (before.fromSchedule) await workforce.unpostGigShift(before.shiftId);
  else await workforce.cancelShift(before.shiftId);

  const updated = await marketplaceTx(deps.prisma, async (tx) => {
    const r = await tx.posting.updateMany({ where: { id, status: 'OPEN' }, data: { status: 'CANCELLED', version: { increment: 1 } } });
    if (r.count !== 1) throw new MarketplaceError('CONFLICT', 'posting is not open');
    const p = await tx.posting.findUniqueOrThrow({ where: { id } });
    // Pending offers on a cancelled posting can no longer be accepted.
    await tx.offer.updateMany({
      where: { postingId: id, status: { in: ['OFFERED', 'APPLIED', 'ACCEPTED_BY_WORKER', 'ACCEPTED_BY_RESTAURANT'] } },
      data: { status: 'EXPIRED', version: { increment: 1 } },
    });
    await enqueue(prismaTx(tx), {
      type: 'marketplace.posting.cancelled',
      aggregateId: p.id,
      aggregateVersion: p.version,
      tenantId: p.restaurantId,
      data: postingEventData(p, restaurant),
    });
    return p;
  });
  return toPostingDto(updated, restaurant);
}

/** The restaurant's own postings (owner list), newest start first, at most 200. */
export async function listPostings(
  prisma: PrismaClient,
  actor: PostingActor,
  query: { restaurantId: string; status?: Posting['status'] },
): Promise<PostingDto[]> {
  requireTenant(actor, query.restaurantId);
  const rows = (await prisma.posting.findMany({
    where: { restaurantId: query.restaurantId, ...(query.status ? { status: query.status } : {}) },
    orderBy: [{ startAt: 'desc' }, { id: 'asc' }],
    take: 200,
    include: { restaurant: true },
  })) as PostingWithRestaurant[];
  return rows.map((p) => toPostingDto(p, p.restaurant));
}

/** Marks OPEN postings whose start has passed as EXPIRED. Returns how many changed. */
export async function expirePostings(prisma: PrismaClient, now: Date): Promise<number> {
  const r = await prisma.posting.updateMany({
    where: { status: 'OPEN', startAt: { lte: now } },
    data: { status: 'EXPIRED', version: { increment: 1 } },
  });
  return r.count;
}

const publicWhere = (now: Date) => ({ status: 'OPEN' as const, startAt: { gt: now }, restaurant: { isListed: true } });

/** Public gig board (E29): open, future, listed. Filters from GigsQuery. */
export async function listGigs(prisma: PrismaClient, input: unknown, now: Date): Promise<PostingDto[]> {
  const q = parseInput(GigsQuery, input);
  const from = q.from ? new Date(q.from) : undefined;
  const to = q.to ? new Date(q.to) : undefined;
  const rows = (await prisma.posting.findMany({
    where: {
      ...publicWhere(now),
      ...(q.positionCode ? { positionCode: q.positionCode as PositionCode } : {}),
      ...(q.minRateCents !== undefined ? { hourlyRateCents: { gte: q.minRateCents } } : {}),
      ...(from || to ? { AND: [...(from ? [{ endAt: { gt: from } }] : []), ...(to ? [{ startAt: { lt: to } }] : [])] } : {}),
      ...(q.townCode || q.cuisineType
        ? {
            restaurant: {
              isListed: true,
              ...(q.townCode ? { townCode: q.townCode } : {}),
              // T1703: postings whose restaurant lists the cuisine (bound by Prisma, never interpolated).
              ...(q.cuisineType ? { cuisineTypes: { has: q.cuisineType } } : {}),
            },
          }
        : {}),
    },
    orderBy: [{ startAt: 'asc' }, { id: 'asc' }],
    take: GIGS_PAGE_LIMIT,
    include: { restaurant: true },
  })) as PostingWithRestaurant[];
  return rows.map((p) => toPostingDto(p, p.restaurant));
}

export async function getGig(prisma: PrismaClient, id: string, now: Date): Promise<PostingDto> {
  if (id.length < 1 || id.length > 64) throw new MarketplaceError('NOT_FOUND');
  const p = (await prisma.posting.findFirst({ where: { id, ...publicWhere(now) }, include: { restaurant: true } })) as PostingWithRestaurant | null;
  if (!p) throw new MarketplaceError('NOT_FOUND');
  return toPostingDto(p, p.restaurant);
}
