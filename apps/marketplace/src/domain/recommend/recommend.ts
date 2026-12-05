// Recommendations (T606). Two rankings, both built on the pure engine in @mesero/matching:
//   FILL_GAPS    (restaurant side) workers for one of the restaurant's open postings, mode FILL_GAPS.
//   PREFERENCES  (worker side) open postings for the caller, mode PREFERENCES. A posting that misses one of the
//                worker's preferences is kept and flagged with `mismatches` (T1306); only blocked, busy and
//                rest-gap postings are hidden. Availability here is the worker's own (WorkerOwnAvailability, T1400),
//                shared or not; FILL_GAPS reads only the rows shared with the posting's restaurant.
// Candidates are pre-filtered with the cheap hard filters, then Calendar is asked once per request for the free/busy
// of the pairs that survive. If Calendar cannot answer, nothing is claimed: the request fails with UNAVAILABLE.
// The nightly refresh fills the `recommendation` cache for FILL_GAPS (one transaction per posting).
import { knownCuisineTypes, type ImageUrlPolicy, type PostingDto, type WorkerCardDto } from '@mesero/contracts';
import {
  hardFilter,
  preferenceCheck,
  rank,
  type Candidate,
  type Gap,
  type PairFacts,
  type Range,
  type Ranked,
  type WorkerPrefs,
} from '@mesero/matching';
import type { Posting, PrismaClient, RestaurantPublic, WorkerProfile } from '../../generated/prisma/client';
import type { OccupancyChecker } from '../../lib/calendar-http';
import { marketplaceTx } from '../../lib/tx';
import { MarketplaceError } from '../../server/errors';
import { toWorkerCard } from '../profile/profile';
import { toPostingDto } from '../postings/postings';

export interface RecommendDeps {
  prisma: PrismaClient;
  occupancy: OccupancyChecker;
  now: () => Date;
  /** Worker photos outside this policy are shown as null (T1100). */
  images: ImageUrlPolicy;
}

export interface RecommendActor {
  userId: string;
  tenantId: string | undefined;
  /** Token scopes; `postings:write` marks an owner/manager acting for the token's restaurant. */
  scopes: readonly string[];
}

export const GAP_CANDIDATE_LIMIT = 500;
export const GAP_RESULT_LIMIT = 20;
export const POSTING_CANDIDATE_LIMIT = 300;
export const POSTING_RESULT_LIMIT = 20;
const DEFAULT_REFRESH_POSTINGS = 200;

type PostingRow = Posting & { restaurant: RestaurantPublic };

interface WorkerCandidate extends Candidate {
  row: WorkerProfile;
  windows: Range[];
}

interface PostingCandidate extends Candidate {
  posting: PostingRow;
}

// ── Mapping from rows to engine input ───────────────────────────────────────────────────────────────

function gapOf(p: Posting, r: RestaurantPublic): Gap {
  return {
    postingId: p.id,
    restaurantId: p.restaurantId,
    positionCode: p.positionCode,
    townCode: r.townCode,
    startAt: p.startAt.toISOString(),
    endAt: p.endAt.toISOString(),
    hourlyRateCents: p.hourlyRateCents,
    tipPolicy: p.tipPolicy,
    restaurantRatingAvg: r.ratingAvg,
    restaurantRatingCount: r.ratingCount,
    // T1703: a shared cuisine is a soft plus in the ranking, never a filter.
    cuisineTypes: knownCuisineTypes(r.cuisineTypes),
  };
}

function prefsOf(row: WorkerProfile): WorkerPrefs {
  return {
    userId: row.userId,
    positions: row.positions,
    townCodes: row.townCodes,
    preferredDays: row.preferredDays,
    preferredBands: row.preferredBands,
    maxHoursPerWeek: row.maxHoursPerWeek,
    minHourlyCents: row.minHourlyCents,
    minShiftMinutes: row.minShiftMinutes,
    maxShiftMinutes: row.maxShiftMinutes,
    ratingAvg: row.ratingAvg,
    ratingCount: row.ratingCount,
    cuisineTypes: knownCuisineTypes(row.cuisineTypes),
  };
}

/**
 * Concrete windows from a WorkerAvailability JSON column. Anything malformed is dropped, so a broken row can only
 * make a worker look less available, never more.
 */
export function windowsOf(json: unknown): Range[] {
  if (!Array.isArray(json)) return [];
  const out: Range[] = [];
  for (const w of json) {
    if (!w || typeof w !== 'object') continue;
    const { startAt, endAt } = w as Record<string, unknown>;
    if (typeof startAt !== 'string' || typeof endAt !== 'string') continue;
    const s = Date.parse(startAt);
    const e = Date.parse(endAt);
    if (Number.isFinite(s) && Number.isFinite(e) && e > s) out.push({ startAt, endAt });
  }
  return out;
}

const busyIfNotFree = (gap: Gap, free: boolean): PairFacts['busy'] =>
  free ? [] : [{ startAt: gap.startAt, endAt: gap.endAt, kind: 'WORK' }];

/**
 * Asks Calendar once for every pair. Any failure (network, non-200, malformed answer, wrong count) becomes
 * UNAVAILABLE: the caller must never treat an unchecked worker as free.
 */
async function freeFor(occupancy: OccupancyChecker, pairs: { userId: string; gap: Gap }[]): Promise<boolean[]> {
  if (pairs.length === 0) return [];
  try {
    const free = await occupancy.freeMany(
      pairs.map((p) => ({ userId: p.userId, startAt: new Date(p.gap.startAt), endAt: new Date(p.gap.endAt) })),
    );
    if (free.length !== pairs.length) throw new Error('calendar answered a different number of pairs');
    return free;
  } catch {
    throw new MarketplaceError('UNAVAILABLE');
  }
}

// ── FILL_GAPS: workers for one posting ──────────────────────────────────────────────────────────────

/**
 * Ranks the discoverable workers for `posting`. `excludeUserId` is the acting owner (never recommended to
 * themselves); the nightly job passes null. Throws UNAVAILABLE when Calendar cannot answer.
 */
async function rankGapWorkers(deps: RecommendDeps, posting: PostingRow, excludeUserId: string | null): Promise<Ranked<WorkerCandidate>[]> {
  const now = deps.now();
  const gap = gapOf(posting, posting.restaurant);
  const rows = await deps.prisma.workerProfile.findMany({
    where: {
      discoverable: true,
      positions: { has: posting.positionCode },
      ...(excludeUserId ? { userId: { not: excludeUserId } } : {}),
    },
    orderBy: { userId: 'asc' },
    take: GAP_CANDIDATE_LIMIT,
  });
  if (rows.length === 0) return [];
  const userIds = rows.map((r) => r.userId);

  const [offers, availability, blocks] = await Promise.all([
    deps.prisma.offer.findMany({ where: { postingId: posting.id, workerUserId: { in: userIds } }, select: { workerUserId: true } }),
    deps.prisma.workerAvailability.findMany({ where: { restaurantId: posting.restaurantId, userId: { in: userIds } } }),
    deps.prisma.block.findMany({ where: { restaurantId: posting.restaurantId, userId: { in: userIds } }, select: { userId: true } }),
  ]);
  const offered = new Set(offers.map((o) => o.workerUserId));
  const blocked = new Set(blocks.map((b) => b.userId));
  // Only the row for this restaurant counts: no row means the worker never shared availability with it (unknown → fails).
  const windowsByUser = new Map(availability.map((a) => [a.userId, windowsOf(a.windows)]));

  const pre: { row: WorkerProfile; windows: Range[] | null }[] = [];
  for (const row of rows) {
    if (offered.has(row.userId)) continue;
    const windows = windowsByUser.get(row.userId) ?? null;
    const facts: PairFacts = { availability: windows, busy: [], scheduledMinutesThatWeek: 0, blocked: blocked.has(row.userId) };
    if (hardFilter(gap, prefsOf(row), facts).ok) pre.push({ row, windows });
  }

  const free = await freeFor(
    deps.occupancy,
    pre.map((c) => ({ userId: c.row.userId, gap })),
  );

  const candidates: WorkerCandidate[] = pre.map((c, i) => ({
    gap,
    worker: prefsOf(c.row),
    facts: {
      // scheduledMinutesThatWeek: Marketplace does not know the worker's other shifts yet (Calendar/Workforce own them),
      // so the weekly hours cap is not enforced here; the worker's own cap is still in the profile.
      availability: c.windows,
      busy: busyIfNotFree(gap, free[i]!),
      scheduledMinutesThatWeek: 0,
      blocked: blocked.has(c.row.userId),
    },
    row: c.row,
    windows: c.windows ?? [],
  }));
  return rank(candidates, 'FILL_GAPS', now);
}

/** Owner/manager view: ranked workers for one of the restaurant's open postings. */
export async function recommendForGap(deps: RecommendDeps, actor: RecommendActor, postingId: string): Promise<RankedWorkerDto[]> {
  const posting = (await deps.prisma.posting.findUnique({ where: { id: postingId }, include: { restaurant: true } })) as PostingRow | null;
  // Other tenants' postings are indistinguishable from missing ones.
  if (!posting || !actor.tenantId || posting.restaurantId !== actor.tenantId || !actor.scopes.includes('postings:write')) {
    throw new MarketplaceError('NOT_FOUND');
  }
  if (posting.status !== 'OPEN' || posting.startAt.getTime() <= deps.now().getTime()) {
    throw new MarketplaceError('CONFLICT', 'posting is not open');
  }
  const ranked = await rankGapWorkers(deps, posting, actor.userId);
  return ranked.slice(0, GAP_RESULT_LIMIT).map((r) => ({
    ...toWorkerCard(r.candidate.row, deps.images, r.candidate.windows as WorkerCardWindows),
    score: r.score,
    reasons: r.reasons,
  }));
}

type WorkerCardWindows = NonNullable<WorkerCardDto['availability']>['windows'];
/** Same shapes as contracts RankedWorkerDto / RankedPostingDto (those are values only). */
export type RankedWorkerDto = WorkerCardDto & { score: number; reasons: string[] };
export type RankedPostingDto = PostingDto & { score: number; reasons: string[]; mismatches: string[] };

// ── PREFERENCES: open postings for the caller ───────────────────────────────────────────────────────

/**
 * Worker view: open, future, listed postings ranked for this worker. Postings outside the worker's preferences
 * (other positions or towns, low rate, shift length, outside availability, over the weekly cap) are included after
 * the ones that fit, each with its `mismatches`.
 */
export async function recommendForMe(deps: RecommendDeps, actor: RecommendActor): Promise<RankedPostingDto[]> {
  const row = await deps.prisma.workerProfile.findUnique({ where: { userId: actor.userId } });
  if (!row) throw new MarketplaceError('NOT_FOUND');
  const now = deps.now();
  const postings = (await deps.prisma.posting.findMany({
    where: {
      status: 'OPEN',
      startAt: { gt: now },
      restaurant: { isListed: true },
      offers: { none: { workerUserId: actor.userId } },
    },
    orderBy: [{ startAt: 'asc' }, { id: 'asc' }],
    take: POSTING_CANDIDATE_LIMIT,
    include: { restaurant: true },
  })) as PostingRow[];
  if (postings.length === 0) return [];

  const [own, availability, blocks] = await Promise.all([
    deps.prisma.workerOwnAvailability.findUnique({ where: { userId: actor.userId }, select: { windows: true } }),
    deps.prisma.workerAvailability.findMany({ where: { userId: actor.userId }, select: { windows: true } }),
    deps.prisma.block.findMany({
      where: { userId: actor.userId, restaurantId: { in: [...new Set(postings.map((p) => p.restaurantId))] } },
      select: { restaurantId: true },
    }),
  ]);
  const blocked = new Set(blocks.map((b) => b.restaurantId));
  // The worker asks for themselves, so their own windows count whether or not they shared them (T1400). An own row
  // with no windows (no rules) means no availability. Until Calendar's event has filled the own row, fall back to
  // the union of the rows they shared. With no availability at all, the gap itself is taken as available (unknown
  // availability must not flag every gig).
  let unionWindows: Range[];
  let noRows: boolean;
  if (own) {
    unionWindows = windowsOf(own.windows);
    noRows = Array.isArray(own.windows) && own.windows.length === 0;
  } else {
    unionWindows = availability.flatMap((a) => windowsOf(a.windows));
    noRows = availability.length === 0;
  }
  const prefs = prefsOf(row);

  const pre: { posting: PostingRow; gap: Gap; windows: Range[] }[] = [];
  for (const posting of postings) {
    const gap = gapOf(posting, posting.restaurant);
    const windows = noRows ? [{ startAt: gap.startAt, endAt: gap.endAt }] : unionWindows;
    const facts: PairFacts = { availability: windows, busy: [], scheduledMinutesThatWeek: 0, blocked: blocked.has(posting.restaurantId) };
    if (preferenceCheck(gap, prefs, facts).ok) pre.push({ posting, gap, windows });
  }

  const free = await freeFor(
    deps.occupancy,
    pre.map((c) => ({ userId: actor.userId, gap: c.gap })),
  );
  const candidates: PostingCandidate[] = pre.map((c, i) => ({
    gap: c.gap,
    worker: prefs,
    facts: {
      availability: c.windows,
      busy: busyIfNotFree(c.gap, free[i]!),
      // See rankGapWorkers: the weekly hours cap needs Calendar's scheduled minutes, not known here yet.
      scheduledMinutesThatWeek: 0,
      blocked: blocked.has(c.posting.restaurantId),
    },
    posting: c.posting,
  }));

  return rank(candidates, 'PREFERENCES', now)
    .slice(0, POSTING_RESULT_LIMIT)
    .map((r) => ({
      ...toPostingDto(r.candidate.posting, r.candidate.posting.restaurant),
      score: r.score,
      reasons: r.reasons,
      mismatches: r.mismatches,
    }));
}

// ── Nightly: fill the FILL_GAPS cache ───────────────────────────────────────────────────────────────

export interface RefreshResult {
  /** Postings whose ranking was recomputed and stored. */
  postings: number;
  /** Recommendation rows written across those postings. */
  rows: number;
  /** Postings left with their previous rows because Calendar could not answer. */
  skipped: number;
}

/**
 * Recomputes FILL_GAPS for each open future posting (startAt order, at most `maxPostings`). Per posting, one
 * transaction deletes the old rows and inserts the new top list. A Calendar failure leaves that posting's rows as they were.
 */
export async function refreshRecommendations(deps: RecommendDeps, opts: { maxPostings?: number } = {}): Promise<RefreshResult> {
  const now = deps.now();
  const postings = (await deps.prisma.posting.findMany({
    where: { status: 'OPEN', startAt: { gt: now } },
    orderBy: [{ startAt: 'asc' }, { id: 'asc' }],
    take: opts.maxPostings ?? DEFAULT_REFRESH_POSTINGS,
    include: { restaurant: true },
  })) as PostingRow[];

  const result: RefreshResult = { postings: 0, rows: 0, skipped: 0 };
  for (const posting of postings) {
    let ranked: Ranked<WorkerCandidate>[];
    try {
      ranked = await rankGapWorkers(deps, posting, null);
    } catch (e) {
      if (e instanceof MarketplaceError && e.code === 'UNAVAILABLE') {
        result.skipped++;
        continue;
      }
      throw e;
    }
    const data = ranked.slice(0, GAP_RESULT_LIMIT).map((r) => ({
      mode: 'FILL_GAPS',
      subjectId: posting.id,
      candidateId: r.candidate.worker.userId,
      score: r.score,
      reasons: r.reasons,
    }));
    await marketplaceTx(deps.prisma, async (tx) => {
      await tx.recommendation.deleteMany({ where: { mode: 'FILL_GAPS', subjectId: posting.id } });
      if (data.length > 0) await tx.recommendation.createMany({ data });
    });
    result.postings++;
    result.rows += data.length;
  }
  return result;
}
