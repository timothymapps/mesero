// Offers, applications and the mutual match (T609). Appendix D + docs/marketplace-matching.md.
//
// An OFFER is the restaurant's yes (owner/manager → worker); an APPLICATION is the worker's yes. The other side's
// ACCEPT is the second yes: the offer becomes ACCEPTED_BY_WORKER / ACCEPTED_BY_RESTAURANT and a Match is created in
// RESERVING. Then:
//   Workforce book (key = match id) ok      → CONFIRMED, posting FILLED, other pending offers EXPIRED,
//                                             marketplace.match.confirmed (Core creates the BOOKING contact grant)
//   Workforce refuses (busy / shift taken)  → FAILED with the reason, marketplace.match.failed (notify both)
//   Workforce unreachable / uncertain       → stays RESERVING; the retry cron calls book again with the same key
// Rate and tip policy are frozen on the offer when it is created. Accepting needs the posting OPEN and in the
// future; accepts on one posting are serialised by a row lock, and the partial unique index
// match_one_confirmed_per_shift is the last line of defence (E17).
//
// Who's who (T1100): responses to the restaurant side carry `worker` (WorkerSummaryDto: name, photo, positions,
// rating; never a phone or email), loaded in one query per response. The worker side always gets `worker: null`.
import {
  CompleteMatchBody,
  CreateApplicationBody,
  CreateOfferBody,
  ListMatchesQuery,
  ListOffersQuery,
  RespondOfferBody,
  type ImageUrlPolicy,
  type MatchDto,
  type OfferDto,
  type PositionCode,
  type RespondOfferResult,
  type WorkerSummaryDto,
} from '@mesero/contracts';
import { enqueue, prismaTx } from '@mesero/events';
import type { Match, Offer, Posting, PrismaClient } from '../../generated/prisma/client';
import type { OccupancyChecker } from '../../lib/calendar-http';
import type { PayoutsGate } from '../../lib/payouts';
import { marketplaceTx, type MarketplaceTx } from '../../lib/tx';
import type { WorkforceGateway } from '../../lib/workforce-http';
import { isUniqueViolation, MarketplaceError, parseInput } from '../../server/errors';
import { toWorkerSummary, workerSummaries } from '../profile/profile';

export interface OfferActor {
  userId: string;
  tenantId: string | undefined;
  /** Token scopes; `postings:write` marks an owner/manager acting for the token's restaurant. */
  scopes: readonly string[];
}

export interface OfferDeps {
  prisma: PrismaClient;
  workforce: (actor: { userId: string; tenantId: string }) => WorkforceGateway;
  payouts: PayoutsGate;
  /** Calendar free/busy, asked as the acting worker (T1501). Throws when Calendar cannot answer. */
  occupancy: (actorUserId: string) => OccupancyChecker;
  offerTtlHours: number;
  now: () => Date;
  /** Worker photos outside this policy are shown as null. */
  images: ImageUrlPolicy;
}

const PENDING = ['OFFERED', 'APPLIED'] as const;
const LIVE_MATCH = ['RESERVING', 'CONFIRMED', 'COMPLETED', 'PAID'] as const;
export const RETRY_BATCH = 25;

type MatchWithOffer = Match & { offer: Offer & { posting: Posting } };

// ── DTOs and events ─────────────────────────────────────────────────────────────────────────────────

/**
 * `worker` is for the restaurant side only; leave it null for the worker's own view. `match` is the match the offer
 * produced, if any (T1301): a FAILED one tells both sides the shift could not be assigned.
 */
export function toOfferDto(
  o: Offer,
  worker: WorkerSummaryDto | null = null,
  match: Match | null = null,
  filledElsewhere = false,
  job: JobFacts | null = null,
): OfferDto {
  return {
    id: o.id,
    postingId: o.postingId,
    kind: o.kind,
    restaurantId: o.restaurantId,
    workerUserId: o.workerUserId,
    status: o.status,
    hourlyRateCents: o.hourlyRateCents,
    tipPolicy: o.tipPolicy,
    message: o.message,
    expiresAt: o.expiresAt.toISOString(),
    worker,
    match: match ? { status: match.status, failureReason: match.failureReason ?? null } : null,
    filledElsewhere: o.status === 'EXPIRED' && filledElsewhere,
    job: job ? { ...job, startAt: job.startAt.toISOString(), endAt: job.endAt.toISOString() } : null,
  };
}

/** The job an offer is for (T1821): the restaurant's public name and slug, and the posting's position and window. */
export interface JobFacts {
  restaurantName: string;
  restaurantSlug: string;
  positionCode: PositionCode;
  startAt: Date;
  endAt: Date;
}

export function jobOf(p: { positionCode: PositionCode; startAt: Date; endAt: Date; restaurant: { name: string; slug: string } }): JobFacts {
  return {
    restaurantName: p.restaurant.name,
    restaurantSlug: p.restaurant.slug,
    positionCode: p.positionCode,
    startAt: p.startAt,
    endAt: p.endAt,
  };
}

/** `worker` is for the restaurant side only; leave it null for the worker's own view. */
export function toMatchDto(m: MatchWithOffer, worker: WorkerSummaryDto | null = null): MatchDto {
  return {
    id: m.id,
    offerId: m.offerId,
    postingId: m.offer.postingId,
    restaurantId: m.restaurantId,
    workerUserId: m.workerUserId,
    shiftId: m.shiftId,
    status: m.status,
    failureReason: m.failureReason,
    startAt: m.offer.posting.startAt.toISOString(),
    endAt: m.offer.posting.endAt.toISOString(),
    hourlyRateCents: m.offer.hourlyRateCents,
    positionCode: m.offer.posting.positionCode,
    worker,
  };
}

type OfferEvent = 'marketplace.offer.created' | 'marketplace.offer.accepted' | 'marketplace.offer.declined' | 'marketplace.offer.expired';
type MatchEvent = 'marketplace.match.created' | 'marketplace.match.confirmed' | 'marketplace.match.failed';

async function offerEvent(tx: MarketplaceTx, type: OfferEvent, o: Offer, job?: JobFacts): Promise<void> {
  await enqueue(prismaTx(tx), {
    type,
    aggregateId: o.id,
    aggregateVersion: o.version,
    tenantId: o.restaurantId,
    data: {
      offerId: o.id,
      postingId: o.postingId,
      restaurantId: o.restaurantId,
      workerUserId: o.workerUserId,
      hourlyRateCents: o.hourlyRateCents,
      kind: o.kind,
      // T1821: what the offer text names. Only on created (the text is the only consumer).
      ...(job
        ? {
            restaurantName: job.restaurantName.slice(0, 200),
            positionCode: job.positionCode,
            startAt: job.startAt.toISOString(),
            endAt: job.endAt.toISOString(),
          }
        : {}),
    },
  });
}

async function matchEvent(tx: MarketplaceTx, type: MatchEvent, m: Match, endAt: Date): Promise<void> {
  await enqueue(prismaTx(tx), {
    type,
    aggregateId: m.id,
    aggregateVersion: m.version,
    tenantId: m.restaurantId,
    data: {
      matchId: m.id,
      restaurantId: m.restaurantId,
      workerUserId: m.workerUserId,
      shiftId: m.shiftId,
      endAt: endAt.toISOString(),
      ...(m.failureReason ? { reason: m.failureReason } : {}),
    },
  });
}

// ── helpers ─────────────────────────────────────────────────────────────────────────────────────────

const actsForRestaurant = (actor: OfferActor, restaurantId: string) =>
  actor.tenantId === restaurantId && actor.scopes.includes('postings:write');

function expiryFor(deps: OfferDeps, posting: Posting): Date {
  const ttl = new Date(deps.now().getTime() + deps.offerTtlHours * 3_600_000);
  return ttl < posting.startAt ? ttl : posting.startAt;
}

function requireOpen(deps: OfferDeps, posting: Posting): void {
  if (posting.status !== 'OPEN' || posting.startAt.getTime() <= deps.now().getTime()) {
    throw new MarketplaceError('CONFLICT', 'posting is not open');
  }
}

async function blocked(prisma: PrismaClient, workerUserId: string, restaurantId: string): Promise<boolean> {
  return (await prisma.block.count({ where: { userId: workerUserId, restaurantId } })) > 0;
}

/** One worker's summary for a single restaurant-side response; null when the worker has no profile. */
async function summaryOf(deps: Pick<OfferDeps, 'prisma' | 'images'>, workerUserId: string): Promise<WorkerSummaryDto | null> {
  return (await workerSummaries(deps.prisma, [workerUserId], deps.images)).get(workerUserId) ?? null;
}

async function requirePayouts(deps: OfferDeps, userId: string): Promise<void> {
  if (!(await deps.payouts.payoutsEnabled(userId))) throw new MarketplaceError('PAYOUTS_NOT_ENABLED');
}

/**
 * Does the worker already have a shift or booking overlapping the posting's window (Calendar: occupied)? If Calendar
 * cannot answer, the worker is let through: the owner-side check at booking still protects the shift, and the
 * outage is logged (no ids, no names).
 */
async function workerBusy(deps: OfferDeps, userId: string, posting: Pick<Posting, 'startAt' | 'endAt'>): Promise<boolean> {
  try {
    const [free] = await deps.occupancy(userId).freeMany([{ userId, startAt: posting.startAt, endAt: posting.endAt }]);
    return free === false;
  } catch {
    console.warn('[marketplace] calendar unavailable: busy check skipped');
    return false;
  }
}

async function insertOffer(deps: OfferDeps, data: Parameters<MarketplaceTx['offer']['create']>[0]['data'], job: JobFacts): Promise<Offer> {
  try {
    return await marketplaceTx(deps.prisma, async (tx) => {
      const o = await tx.offer.create({ data });
      await offerEvent(tx, 'marketplace.offer.created', o, job);
      return o;
    });
  } catch (e) {
    if (isUniqueViolation(e)) throw new MarketplaceError('CONFLICT', 'there is already an offer for this worker and posting');
    throw e;
  }
}

// ── create ──────────────────────────────────────────────────────────────────────────────────────────

/** Restaurant → worker. Owner/manager of the posting's restaurant; the worker must have a discoverable profile. */
export async function createOffer(deps: OfferDeps, actor: OfferActor, input: unknown): Promise<OfferDto> {
  const body = parseInput(CreateOfferBody, input);
  const posting = await deps.prisma.posting.findUnique({
    where: { id: body.postingId },
    include: { restaurant: { select: { name: true, slug: true } } },
  });
  if (!posting || !actsForRestaurant(actor, posting.restaurantId)) throw new MarketplaceError('NOT_FOUND');
  requireOpen(deps, posting);
  if (body.workerUserId === actor.userId) throw new MarketplaceError('UNPROCESSABLE', 'cannot send an offer to yourself');
  const profile = await deps.prisma.workerProfile.findUnique({ where: { userId: body.workerUserId } });
  // Hidden, missing or blocked (either direction) all look the same.
  if (!profile || !profile.discoverable || (await blocked(deps.prisma, body.workerUserId, posting.restaurantId))) {
    throw new MarketplaceError('NOT_FOUND');
  }
  const job = jobOf(posting);
  const o = await insertOffer(
    deps,
    {
      postingId: posting.id,
      kind: 'OFFER',
      restaurantId: posting.restaurantId,
      workerUserId: body.workerUserId,
      status: 'OFFERED',
      hourlyRateCents: posting.hourlyRateCents,
      tipPolicy: posting.tipPolicy,
      message: body.message ?? null,
      expiresAt: expiryFor(deps, posting),
    },
    job,
  );
  return toOfferDto(o, toWorkerSummary(profile, deps.images), null, false, job);
}

/** Worker → posting. Public postings only (open, future, listed restaurant); needs a profile and payouts. */
export async function createApplication(deps: OfferDeps, actor: OfferActor, input: unknown): Promise<OfferDto> {
  const body = parseInput(CreateApplicationBody, input);
  const posting = await deps.prisma.posting.findUnique({ where: { id: body.postingId }, include: { restaurant: true } });
  if (!posting || !posting.restaurant.isListed || (await blocked(deps.prisma, actor.userId, posting.restaurantId))) {
    throw new MarketplaceError('NOT_FOUND');
  }
  requireOpen(deps, posting);
  const profile = await deps.prisma.workerProfile.findUnique({ where: { userId: actor.userId } });
  if (!profile) throw new MarketplaceError('UNPROCESSABLE', 'create your worker profile first');
  await requirePayouts(deps, actor.userId);
  if (await workerBusy(deps, actor.userId, posting)) throw new MarketplaceError('WORKER_BUSY');
  const job = jobOf(posting);
  const o = await insertOffer(
    deps,
    {
      postingId: posting.id,
      kind: 'APPLICATION',
      restaurantId: posting.restaurantId,
      workerUserId: actor.userId,
      status: 'APPLIED',
      hourlyRateCents: posting.hourlyRateCents,
      tipPolicy: posting.tipPolicy,
      message: body.message ?? null,
      expiresAt: expiryFor(deps, posting),
    },
    job,
  );
  return toOfferDto(o, null, null, false, job);
}

// ── pre-apply check ─────────────────────────────────────────────────────────────────────────────────

/**
 * Worker (the caller): is the posting's window already taken by one of their own shifts or bookings? Lets the gig
 * page disable "Aplicar" before the worker tries. Listed restaurants only, like the board; answers a boolean only.
 */
export async function applyCheck(deps: OfferDeps, actor: OfferActor, postingId: string): Promise<{ busy: boolean }> {
  const posting = await deps.prisma.posting.findUnique({ where: { id: postingId }, include: { restaurant: true } });
  if (!posting || !posting.restaurant.isListed) throw new MarketplaceError('NOT_FOUND');
  return { busy: await workerBusy(deps, actor.userId, posting) };
}

// ── respond ─────────────────────────────────────────────────────────────────────────────────────────

/**
 * ACCEPT or DECLINE by the party who did not create the offer: the worker answers an OFFER, the owner/manager an
 * APPLICATION. Anyone else: NOT_FOUND (not a party) or FORBIDDEN (a party, but this is not their move).
 */
export async function respondToOffer(deps: OfferDeps, actor: OfferActor, offerId: string, input: unknown): Promise<RespondOfferResult> {
  const { action } = parseInput(RespondOfferBody, input);
  const offer = await deps.prisma.offer.findUnique({ where: { id: offerId } });
  const isWorker = !!offer && offer.workerUserId === actor.userId;
  const isRestaurant = !!offer && actsForRestaurant(actor, offer.restaurantId);
  if (!offer || (!isWorker && !isRestaurant)) throw new MarketplaceError('NOT_FOUND');
  const mover = offer.kind === 'OFFER' ? isWorker : isRestaurant;
  if (!mover) throw new MarketplaceError('FORBIDDEN', 'the other side has to answer this');
  // The restaurant answers applications; only its response carries the worker card.
  const worker = async () => (offer.kind === 'APPLICATION' ? summaryOf(deps, offer.workerUserId) : null);
  if (!(PENDING as readonly string[]).includes(offer.status)) throw new MarketplaceError('CONFLICT', `offer is ${offer.status}`);
  if (offer.expiresAt.getTime() <= deps.now().getTime()) {
    await expireOne(deps.prisma, offer);
    throw new MarketplaceError('CONFLICT', 'offer has expired');
  }

  if (action === 'DECLINE') {
    const declined = await marketplaceTx(deps.prisma, async (tx) => {
      const r = await tx.offer.updateMany({ where: { id: offer.id, version: offer.version }, data: { status: 'DECLINED', version: { increment: 1 } } });
      if (r.count !== 1) throw new MarketplaceError('CONFLICT', 'offer changed; reload');
      const o = await tx.offer.findUniqueOrThrow({ where: { id: offer.id } });
      await offerEvent(tx, 'marketplace.offer.declined', o);
      return o;
    });
    return { offer: toOfferDto(declined, await worker()), match: null };
  }

  if (offer.kind === 'OFFER') {
    await requirePayouts(deps, offer.workerUserId);
    // The worker's own yes: refuse before anything is written when they are already busy in this window (T1501).
    const target = await deps.prisma.posting.findUniqueOrThrow({ where: { id: offer.postingId } });
    requireOpen(deps, target);
    if (await workerBusy(deps, offer.workerUserId, target)) throw new MarketplaceError('WORKER_BUSY');
  }
  const accepted = offer.kind === 'OFFER' ? 'ACCEPTED_BY_WORKER' : 'ACCEPTED_BY_RESTAURANT';

  const { o, m } = await marketplaceTx(deps.prisma, async (tx) => {
    // Serialise every accept on this posting (E17): the second waits, then sees the first match.
    await tx.$queryRaw`SELECT id FROM posting WHERE id = ${offer.postingId} FOR UPDATE`;
    const posting = await tx.posting.findUniqueOrThrow({ where: { id: offer.postingId } });
    requireOpen(deps, posting);
    const r = await tx.offer.updateMany({
      where: { id: offer.id, version: offer.version, status: offer.status },
      data: { status: accepted, version: { increment: 1 } },
    });
    if (r.count !== 1) throw new MarketplaceError('CONFLICT', 'offer changed; reload');
    const o = await tx.offer.findUniqueOrThrow({ where: { id: offer.id } });
    await offerEvent(tx, 'marketplace.offer.accepted', o);
    const taken = await tx.match.count({ where: { shiftId: posting.shiftId, status: { in: [...LIVE_MATCH] } } });
    const m = await tx.match.create({
      data: {
        offerId: o.id,
        restaurantId: o.restaurantId,
        workerUserId: o.workerUserId,
        shiftId: posting.shiftId,
        status: taken > 0 ? 'FAILED' : 'RESERVING',
        failureReason: taken > 0 ? 'SHIFT_TAKEN' : null,
      },
    });
    await matchEvent(tx, taken > 0 ? 'marketplace.match.failed' : 'marketplace.match.created', m, posting.endAt);
    return { o, m };
  });

  const match = m.status === 'RESERVING' ? await settleMatch(deps, m.id) : await loadMatch(deps.prisma, m.id);
  const summary = await worker();
  return { offer: toOfferDto(o, summary, match), match: toMatchDto(match, summary) };
}

// ── the booking step ────────────────────────────────────────────────────────────────────────────────

async function loadMatch(prisma: PrismaClient | MarketplaceTx, id: string): Promise<MatchWithOffer> {
  return prisma.match.findUniqueOrThrow({ where: { id }, include: { offer: { include: { posting: true } } } });
}

/**
 * Books the worker on the GIG shift and settles the match. Safe to call again for the same RESERVING match (the
 * Workforce key is the match id). Returns the match as it stands afterwards; RESERVING means "try again later".
 */
export async function settleMatch(deps: OfferDeps, matchId: string): Promise<MatchWithOffer> {
  const m = await loadMatch(deps.prisma, matchId);
  if (m.status !== 'RESERVING') return m;
  const profile = await deps.prisma.workerProfile.findUnique({ where: { userId: m.workerUserId } });
  const displayName = profile ? `${profile.firstName} ${profile.lastInitial}.` : 'Trabajador';

  let outcome: Awaited<ReturnType<WorkforceGateway['bookShift']>>;
  try {
    // sub = the worker: the same identity on every retry, so Workforce's per-user idempotency scope is stable.
    outcome = await deps
      .workforce({ userId: m.workerUserId, tenantId: m.restaurantId })
      .bookShift(m.shiftId, { userId: m.workerUserId, displayName }, m.id);
  } catch (e) {
    if (e instanceof MarketplaceError && e.code === 'UNAVAILABLE') return m;
    throw e;
  }

  const posting = m.offer.posting;
  await marketplaceTx(deps.prisma, async (tx) => {
    if (outcome.ok) {
      const r = await tx.match.updateMany({
        where: { id: m.id, status: 'RESERVING' },
        data: { status: 'CONFIRMED', confirmedAt: deps.now(), version: { increment: 1 } },
      });
      if (r.count !== 1) return; // a concurrent settle got here first
      const confirmed = await tx.match.findUniqueOrThrow({ where: { id: m.id } });
      await matchEvent(tx, 'marketplace.match.confirmed', confirmed, posting.endAt);
      const p = await tx.posting.updateMany({ where: { id: posting.id, status: 'OPEN' }, data: { status: 'FILLED', version: { increment: 1 } } });
      if (p.count === 1) {
        const filled = await tx.posting.findUniqueOrThrow({ where: { id: posting.id }, include: { restaurant: true } });
        await enqueue(prismaTx(tx), {
          type: 'marketplace.posting.filled',
          aggregateId: filled.id,
          aggregateVersion: filled.version,
          tenantId: filled.restaurantId,
          data: {
            postingId: filled.id,
            restaurantId: filled.restaurantId,
            positionCode: filled.positionCode,
            townCode: filled.restaurant.townCode as never,
            hourlyRateCents: filled.hourlyRateCents,
            tipPolicy: filled.tipPolicy,
            startAt: filled.startAt.toISOString(),
            endAt: filled.endAt.toISOString(),
          },
        });
      }
      const others = await tx.offer.findMany({ where: { postingId: posting.id, status: { in: [...PENDING] } } });
      for (const o of others) {
        await tx.offer.update({ where: { id: o.id }, data: { status: 'EXPIRED', version: { increment: 1 } } });
        await offerEvent(tx, 'marketplace.offer.expired', { ...o, status: 'EXPIRED', version: o.version + 1 });
      }
    } else {
      const r = await tx.match.updateMany({
        where: { id: m.id, status: 'RESERVING' },
        data: { status: 'FAILED', failureReason: outcome.reason, version: { increment: 1 } },
      });
      if (r.count !== 1) return;
      const failed = await tx.match.findUniqueOrThrow({ where: { id: m.id } });
      await matchEvent(tx, 'marketplace.match.failed', failed, posting.endAt);
    }
  });
  return loadMatch(deps.prisma, m.id);
}

/** Cron: settles RESERVING matches left behind by a Workforce outage. Returns how many were settled. */
export async function retryReserving(deps: OfferDeps): Promise<{ settled: number; pending: number }> {
  const rows = await deps.prisma.match.findMany({ where: { status: 'RESERVING' }, select: { id: true }, take: RETRY_BATCH, orderBy: { id: 'asc' } });
  let settled = 0;
  for (const r of rows) {
    const m = await settleMatch(deps, r.id);
    if (m.status !== 'RESERVING') settled++;
  }
  return { settled, pending: rows.length - settled };
}

// ── expiry ──────────────────────────────────────────────────────────────────────────────────────────

async function expireOne(prisma: PrismaClient, o: Offer): Promise<void> {
  await marketplaceTx(prisma, async (tx) => {
    const r = await tx.offer.updateMany({ where: { id: o.id, version: o.version, status: o.status }, data: { status: 'EXPIRED', version: { increment: 1 } } });
    if (r.count === 1) await offerEvent(tx, 'marketplace.offer.expired', { ...o, status: 'EXPIRED', version: o.version + 1 });
  });
}

/** Cron: pending offers past expiresAt become EXPIRED (one event each). Returns how many changed. */
export async function expireOffers(prisma: PrismaClient, now: Date, batch = 200): Promise<number> {
  const due = await prisma.offer.findMany({ where: { status: { in: [...PENDING] }, expiresAt: { lte: now } }, take: batch, orderBy: { expiresAt: 'asc' } });
  for (const o of due) await expireOne(prisma, o);
  return due.length;
}

// ── completion ──────────────────────────────────────────────────────────────────────────────────────

/**
 * Restaurant marks the shift as worked: CONFIRMED → COMPLETED, once the shift has started. Emits
 * marketplace.match.completed with confirmedMinutes (scheduled minutes unless the owner adjusted them, which needs a
 * reason; Payments enforces the allowed adjustment). Repeating it on a COMPLETED match returns it unchanged.
 */
export async function completeMatch(deps: OfferDeps, actor: OfferActor, matchId: string, input: unknown): Promise<MatchDto> {
  const body = parseInput(CompleteMatchBody, input ?? {});
  const m = await deps.prisma.match.findUnique({ where: { id: matchId }, include: { offer: { include: { posting: { include: { restaurant: { select: { name: true } } } } } } } });
  if (!m || !actsForRestaurant(actor, m.restaurantId)) throw new MarketplaceError('NOT_FOUND');
  if (m.status === 'COMPLETED' || m.status === 'PAID') return toMatchDto(m, await summaryOf(deps, m.workerUserId));
  if (m.status !== 'CONFIRMED') throw new MarketplaceError('CONFLICT', `match is ${m.status}`);
  const posting = m.offer.posting;
  if (posting.startAt.getTime() > deps.now().getTime()) throw new MarketplaceError('CONFLICT', 'the shift has not started');
  const scheduled = Math.round((posting.endAt.getTime() - posting.startAt.getTime()) / 60_000);
  const confirmedMinutes = body.confirmedMinutes ?? Math.min(scheduled, 1440);
  await marketplaceTx(deps.prisma, async (tx) => {
    const r = await tx.match.updateMany({
      where: { id: m.id, version: m.version, status: 'CONFIRMED' },
      data: { status: 'COMPLETED', completedAt: deps.now(), version: { increment: 1 } },
    });
    if (r.count !== 1) throw new MarketplaceError('CONFLICT', 'match changed; reload');
    const done = await tx.match.findUniqueOrThrow({ where: { id: m.id } });
    await enqueue(prismaTx(tx), {
      type: 'marketplace.match.completed',
      aggregateId: done.id,
      aggregateVersion: done.version,
      tenantId: done.restaurantId,
      data: {
        matchId: done.id,
        restaurantId: done.restaurantId,
        workerUserId: done.workerUserId,
        shiftId: done.shiftId,
        endAt: posting.endAt.toISOString(),
        confirmedMinutes,
        hourlyRateCents: m.offer.hourlyRateCents,
        scheduledMinutes: Math.min(Math.max(scheduled, 1), 1440),
        restaurantName: posting.restaurant.name.slice(0, 200),
        ...(body.adjustmentReason ? { reason: body.adjustmentReason.slice(0, 200) } : {}),
      },
    });
  });
  return toMatchDto(await loadMatch(deps.prisma, m.id), await summaryOf(deps, m.workerUserId));
}

// ── lists ───────────────────────────────────────────────────────────────────────────────────────────

function sideFilter(actor: OfferActor, role: 'restaurant' | 'worker') {
  if (role === 'worker') return { workerUserId: actor.userId };
  if (!actor.tenantId || !actor.scopes.includes('postings:read')) throw new MarketplaceError('FORBIDDEN_TENANT');
  return { restaurantId: actor.tenantId };
}

/** Restaurant side: the workers of `rows` in one query. Worker side: no lookup (`worker` stays null). */
async function summariesFor(
  prisma: PrismaClient,
  role: 'restaurant' | 'worker',
  rows: readonly { workerUserId: string }[],
  images: ImageUrlPolicy,
): Promise<Map<string, WorkerSummaryDto>> {
  if (role !== 'restaurant') return new Map();
  return workerSummaries(prisma, rows.map((r) => r.workerUserId), images);
}

export async function listOffers(prisma: PrismaClient, actor: OfferActor, input: unknown, images: ImageUrlPolicy): Promise<OfferDto[]> {
  const q = parseInput(ListOffersQuery, input);
  // The match is one-to-one with the offer (offerId is unique), so one include loads each offer's match (T1301).
  // The posting's status tells an expired offer closed by someone else's acceptance from a real expiry (T1818).
  const rows = await prisma.offer.findMany({
    where: { ...sideFilter(actor, q.role), ...(q.status ? { status: q.status } : {}) },
    // T1821: the job (restaurant name and slug, position, window) for the card.
    include: {
      match: true,
      posting: { select: { status: true, positionCode: true, startAt: true, endAt: true, restaurant: { select: { name: true, slug: true } } } },
    },
    orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
    take: 200,
  });
  const workers = await summariesFor(prisma, q.role, rows, images);
  return rows.map((o) =>
    toOfferDto(o, workers.get(o.workerUserId) ?? null, o.match, o.posting.status === 'FILLED', jobOf(o.posting)),
  );
}

export async function listMatches(prisma: PrismaClient, actor: OfferActor, input: unknown, images: ImageUrlPolicy): Promise<MatchDto[]> {
  const q = parseInput(ListMatchesQuery, input);
  const rows = await prisma.match.findMany({
    where: { ...sideFilter(actor, q.role), ...(q.status ? { status: q.status } : {}) },
    include: { offer: { include: { posting: true } } },
    orderBy: [{ id: 'asc' }],
    take: 200,
  });
  const workers = await summariesFor(prisma, q.role, rows, images);
  return rows
    .map((m) => toMatchDto(m, workers.get(m.workerUserId) ?? null))
    .sort((a, b) => b.startAt.localeCompare(a.startAt));
}
