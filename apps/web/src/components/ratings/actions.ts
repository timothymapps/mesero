'use server';
// Ratings, blocks, reports and "marked as worked" Server Actions (T611). The actor is always the session user. A
// restaurant side needs an active OWNER/MANAGER membership for that restaurant (checked on every call). Inputs are
// validated with the contracts before any call. The client gets Spanish copy, never raw service text.
import { esPR } from '@mesero/ui/i18n';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { requireUser } from 'lib/session';
import { AuthzError, requireMembership } from 'server/authz';
import { marketplace, restaurantContext, ServiceError, ServiceUnavailableError, workerContext, type CallContext } from 'server/clients';
import { ratingsFailure } from './messages';

export type ActionResult = { ok: true } | { ok: false; message: string };

const copy = esPR.ratings;

// Input rules for the actions. They mirror the contracts (CreateRatingBody, CreateReportBody, BlockBody,
// RestaurantBlockBody) but are declared with this app's zod: the contracts' zod instance does not type-check when
// extended here. The Marketplace API validates the body again.
const Ident = z.string().min(1).max(64);
const Stars = z.number().int().min(1).max(5);
const Reason = z.string().trim().min(1).max(1000);

const WorkerRating = z.object({ matchId: Ident, stars: Stars, comment: z.string().max(1000).optional() });
const RestaurantRating = WorkerRating.extend({ restaurantId: Ident });
const WorkerBlock = z.object({ restaurantId: Ident });
const RestaurantBlock = z.object({ restaurantId: Ident, workerUserId: Ident });
const WorkerReport = z.object({ restaurantId: Ident, reason: Reason });
const RestaurantReport = z.object({ restaurantId: Ident, subjectUserId: Ident, reason: Reason });
const Complete = z.object({ restaurantId: Ident, matchId: Ident });

/** The restaurant side: the session user must be an active owner or manager of `restaurantId`. */
async function restaurantSide(restaurantId: string): Promise<CallContext> {
  const { user, membership } = await requireMembership(restaurantId, ['OWNER', 'MANAGER']);
  return restaurantContext({ userId: user.id, restaurantId, role: membership.role });
}

/** Runs the call and maps failures to a message. Redirects (no session) pass through untouched. */
async function run(work: () => Promise<void>, overrides: Partial<Record<string, string>> = {}): Promise<ActionResult> {
  try {
    await work();
    return { ok: true };
  } catch (e) {
    if (e instanceof ServiceError) return { ok: false, message: ratingsFailure(e.code, overrides) };
    if (e instanceof ServiceUnavailableError) return { ok: false, message: ratingsFailure(null) };
    if (e instanceof AuthzError) return { ok: false, message: copy.errors.generic };
    throw e;
  }
}

const invalid: ActionResult = { ok: false, message: copy.errors.invalid };

export async function rateMatchAsWorker(input: unknown): Promise<ActionResult> {
  const user = await requireUser();
  const body = WorkerRating.safeParse(input);
  if (!body.success) return invalid;
  return run(async () => {
    await marketplace().rate(workerContext(user.id), body.data);
    revalidatePath('/ratings');
  }, { CONFLICT: copy.errors.conflict });
}

export async function rateMatchAsRestaurant(input: unknown): Promise<ActionResult> {
  const parsed = RestaurantRating.safeParse(input);
  if (!parsed.success) return invalid;
  const { restaurantId, ...body } = parsed.data;
  return run(async () => {
    await marketplace().rate(await restaurantSide(restaurantId), body);
    revalidatePath(`/ratings/${restaurantId}`);
  }, { CONFLICT: copy.errors.conflict });
}

/** Worker blocks a restaurant. Idempotent. */
export async function blockRestaurantAsWorker(input: unknown): Promise<ActionResult> {
  const user = await requireUser();
  const body = WorkerBlock.safeParse(input);
  if (!body.success) return invalid;
  return run(async () => {
    await marketplace().blockRestaurant(workerContext(user.id), body.data.restaurantId);
    revalidatePath('/ratings');
  });
}

/** Restaurant blocks a worker. */
export async function blockWorkerAsRestaurant(input: unknown): Promise<ActionResult> {
  const parsed = RestaurantBlock.safeParse(input);
  if (!parsed.success) return invalid;
  const { restaurantId, workerUserId } = parsed.data;
  return run(async () => {
    await marketplace().blockWorker(await restaurantSide(restaurantId), workerUserId);
    revalidatePath(`/ratings/${restaurantId}`);
  });
}

export async function reportRestaurantAsWorker(input: unknown): Promise<ActionResult> {
  const user = await requireUser();
  const parsed = WorkerReport.safeParse(input);
  if (!parsed.success) return invalid;
  const { restaurantId, reason } = parsed.data;
  return run(async () => {
    await marketplace().report(workerContext(user.id), { restaurantId, reason });
  }, { RATE_LIMITED: copy.errors.rateLimited });
}

export async function reportWorkerAsRestaurant(input: unknown): Promise<ActionResult> {
  const parsed = RestaurantReport.safeParse(input);
  if (!parsed.success) return invalid;
  const { restaurantId, subjectUserId, reason } = parsed.data;
  return run(async () => {
    await marketplace().report(await restaurantSide(restaurantId), { subjectUserId, reason });
  }, { RATE_LIMITED: copy.errors.rateLimited });
}

/** Restaurant marks a CONFIRMED shift whose start has passed as worked. */
export async function completeMatchAsRestaurant(input: unknown): Promise<ActionResult> {
  const parsed = Complete.safeParse(input);
  if (!parsed.success) return invalid;
  const { restaurantId, matchId } = parsed.data;
  return run(async () => {
    await marketplace().completeMatch(await restaurantSide(restaurantId), matchId);
    revalidatePath(`/ratings/${restaurantId}`);
  }, { CONFLICT: copy.errors.completeConflict });
}
