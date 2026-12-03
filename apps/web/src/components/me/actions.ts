'use server';
// Worker-side Server Actions (T502). The actor is ALWAYS the session user; the client receives only codes, never raw text.
import { PutAvailabilityBody, type AvailabilityRuleInput, type MyAvailabilityDto } from '@mesero/contracts';
import { db } from 'lib/db';
import { requireUser } from 'lib/session';
import { requireMembership, AuthzError } from 'server/authz';
import { calendar, ServiceError, ServiceUnavailableError, workerContext } from 'server/clients';

const MAX_ICS_BYTES = 1024 * 1024;

export type MeResult<T = void> = { ok: true; data: T } | { ok: false; code: string };

/** Maps any failure to a stable code. Raw service text is never returned. */
function failure(e: unknown): { ok: false; code: string } {
  if (e instanceof ServiceUnavailableError) return { ok: false, code: 'UNAVAILABLE' };
  if (e instanceof ServiceError) {
    if (e.status === 413) return { ok: false, code: 'FILE_TOO_LARGE' };
    return { ok: false, code: e.code };
  }
  if (e instanceof AuthzError) return { ok: false, code: e.code };
  return { ok: false, code: 'UNAVAILABLE' };
}

/** Replaces the caller's weekly and one-off availability rules. */
export async function replaceMyRules(rules: unknown): Promise<MeResult<MyAvailabilityDto>> {
  const user = await requireUser();
  const parsed = PutAvailabilityBody.safeParse({ rules });
  if (!parsed.success) return { ok: false, code: 'INVALID_INPUT' };
  try {
    const data = await calendar().replaceMyRules(workerContext(user.id), parsed.data.rules as AvailabilityRuleInput[]);
    return { ok: true, data };
  } catch (e) {
    return failure(e);
  }
}

/** Shares the caller's availability with a restaurant they actively belong to. */
export async function shareAvailability(restaurantId: unknown): Promise<MeResult> {
  return changeShare(restaurantId, 'share');
}

/** Stops sharing the caller's availability with a restaurant. */
export async function unshareAvailability(restaurantId: unknown): Promise<MeResult> {
  return changeShare(restaurantId, 'unshare');
}

async function changeShare(restaurantId: unknown, op: 'share' | 'unshare'): Promise<MeResult> {
  const user = await requireUser();
  if (typeof restaurantId !== 'string' || restaurantId.length < 1 || restaurantId.length > 64) {
    return { ok: false, code: 'INVALID_INPUT' };
  }
  try {
    await requireMembership(restaurantId);
    const ctx = workerContext(user.id);
    if (op === 'share') await calendar().share(ctx, restaurantId);
    else await calendar().unshare(ctx, restaurantId);
    return { ok: true, data: undefined };
  } catch (e) {
    return failure(e);
  }
}

/** Uploads an .ics file. Only the file is read from the form; anything over 1 MB is rejected before any call. */
export async function importIcs(formData: unknown): Promise<MeResult<{ blockCount: number; rangeStart: string | null; rangeEnd: string | null }>> {
  const user = await requireUser();
  if (!(formData instanceof FormData)) return { ok: false, code: 'NO_FILE' };
  const file = formData.get('file');
  if (!(file instanceof Blob) || file.size === 0) return { ok: false, code: 'NO_FILE' };
  if (file.size > MAX_ICS_BYTES) return { ok: false, code: 'FILE_TOO_LARGE' };
  try {
    const data = await calendar().importIcs(workerContext(user.id), file);
    return { ok: true, data };
  } catch (e) {
    return failure(e);
  }
}

/** Deletes the caller's imported calendar blocks. */
export async function deleteImport(): Promise<MeResult> {
  const user = await requireUser();
  try {
    await calendar().deleteImport(workerContext(user.id));
    return { ok: true, data: undefined };
  } catch (e) {
    return failure(e);
  }
}

/** Creates the personal feed. The URL is returned once; it is never logged or stored here. */
export async function createFeedToken(): Promise<MeResult<{ url: string }>> {
  const user = await requireUser();
  try {
    const data = await calendar().createFeedToken(workerContext(user.id));
    return { ok: true, data: { url: data.url } };
  } catch (e) {
    return failure(e);
  }
}

/** Revokes the personal feed; the old URL stops working. */
export async function revokeFeedToken(): Promise<MeResult> {
  const user = await requireUser();
  try {
    await calendar().revokeFeedToken(workerContext(user.id));
    return { ok: true, data: undefined };
  } catch (e) {
    return failure(e);
  }
}

/** Active restaurants for the caller, for the sharing toggles and the shifts list. Selects id, name and role only. */
export async function listMyActiveRestaurants(): Promise<MeResult<{ restaurantId: string; membershipId: string; name: string; role: string }[]>> {
  const user = await requireUser();
  const rows = await db().membership.findMany({
    where: { userId: user.id, status: 'ACTIVE' },
    orderBy: { createdAt: 'asc' },
    select: { id: true, restaurantId: true, role: true, restaurant: { select: { name: true } } },
  });
  return {
    ok: true,
    data: rows.map((r) => ({ restaurantId: r.restaurantId, membershipId: r.id, name: r.restaurant.name, role: r.role })),
  };
}
