'use server';
// Owner/manager offer actions (T610). The membership is resolved again here: a restaurantId from the form is never trusted.
// Results carry codes only; the client maps them to Spanish copy (messages.ts).
import { revalidatePath } from 'next/cache';
import { CreatePostingBody, PositionCode, TipPolicy, type MatchStatus } from '@mesero/contracts';
import { AuthzError, requireMembership } from 'server/authz';
import { marketplace, restaurantContext, ServiceError, ServiceUnavailableError, type CallContext } from 'server/clients';
import type { ActionResult } from './messages';
import { dollarsToCents, postingWindowIso } from './time';

const MANAGER_ROLES = ['OWNER', 'MANAGER'] as const;

/** A code for the client. Service text and stack traces are dropped here. */
function codeOf(e: unknown): string {
  if (e instanceof ServiceError) return e.code;
  if (e instanceof ServiceUnavailableError) return 'UNAVAILABLE';
  return 'UNAVAILABLE';
}

function text(fd: FormData, name: string): string | undefined {
  const v = fd.get(name);
  if (typeof v !== 'string') return undefined;
  const t = v.trim();
  return t === '' ? undefined : t;
}

/** The caller's context for `restaurantId`, or null when they are not an active owner or manager there. */
async function managerContext(restaurantId: string): Promise<CallContext | null> {
  try {
    const { user, membership } = await requireMembership(restaurantId, MANAGER_ROLES);
    return restaurantContext({ userId: user.id, restaurantId, role: membership.role });
  } catch (e) {
    if (e instanceof AuthzError) return null;
    throw e;
  }
}

function pathFor(restaurantId: string): string {
  return `/offers/${restaurantId}`;
}

export async function createPostingAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  const restaurantId = text(formData, 'restaurantId') ?? '';
  const idempotencyKey = text(formData, 'idempotencyKey') ?? '';
  const parsedKey = /^[0-9a-f-]{36}$/i.test(idempotencyKey);
  const position = PositionCode.safeParse(text(formData, 'positionCode'));
  const window = postingWindowIso(text(formData, 'date') ?? '', text(formData, 'startTime') ?? '', text(formData, 'endTime') ?? '');
  const cents = dollarsToCents(text(formData, 'rate') ?? '');
  const tipRaw = text(formData, 'tipPolicy');
  const tip = tipRaw === undefined ? undefined : TipPolicy.safeParse(tipRaw);
  const body = CreatePostingBody.safeParse({
    restaurantId,
    positionCode: position.success ? position.data : undefined,
    startAt: window?.startAt,
    endAt: window?.endAt,
    hourlyRateCents: cents ?? undefined,
    tipPolicyOverride: tip?.success ? tip.data : undefined,
    note: text(formData, 'note'),
  });
  if (!body.success || !parsedKey || (tip && !tip.success)) return { ok: false, scope: 'posting', code: 'VALIDATION' };

  const ctx = await managerContext(restaurantId);
  if (!ctx) return { ok: false, scope: 'posting', code: 'FORBIDDEN' };
  try {
    await marketplace().createPosting(ctx, body.data, idempotencyKey);
  } catch (e) {
    return { ok: false, scope: 'posting', code: codeOf(e) };
  }
  revalidatePath(pathFor(restaurantId));
  return { ok: true, key: 'posted' };
}

export async function cancelPostingAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  const restaurantId = text(formData, 'restaurantId') ?? '';
  const postingId = text(formData, 'postingId');
  if (!postingId) return { ok: false, scope: 'cancel', code: 'VALIDATION' };
  const ctx = await managerContext(restaurantId);
  if (!ctx) return { ok: false, scope: 'cancel', code: 'FORBIDDEN' };
  try {
    await marketplace().cancelPosting(ctx, postingId);
  } catch (e) {
    return { ok: false, scope: 'cancel', code: codeOf(e) };
  }
  revalidatePath(pathFor(restaurantId));
  return { ok: true, key: 'cancelled' };
}

/** Accept or decline a worker's application. An accept can create a match; its status is returned for the copy. */
export async function respondToApplicationAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  const restaurantId = text(formData, 'restaurantId') ?? '';
  const offerId = text(formData, 'offerId');
  const action = text(formData, 'action');
  if (!offerId || (action !== 'ACCEPT' && action !== 'DECLINE')) return { ok: false, scope: 'ownerResponse', code: 'VALIDATION' };
  const ctx = await managerContext(restaurantId);
  if (!ctx) return { ok: false, scope: 'ownerResponse', code: 'FORBIDDEN' };
  try {
    const res = await marketplace().respondToOffer(ctx, offerId, action);
    revalidatePath(pathFor(restaurantId));
    const matchStatus: MatchStatus | null = res.match ? res.match.status : null;
    return action === 'ACCEPT'
      ? { ok: true, key: 'accepted', matchStatus, ...(res.match?.failureReason ? { matchReason: res.match.failureReason } : {}) }
      : { ok: true, key: 'declined' };
  } catch (e) {
    return { ok: false, scope: 'ownerResponse', code: codeOf(e) };
  }
}

/** Offer an open posting to a worker found in search. The worker id comes from the search result, checked by Marketplace. */
export async function createOfferAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  const restaurantId = text(formData, 'restaurantId') ?? '';
  const postingId = text(formData, 'postingId');
  const workerUserId = text(formData, 'workerUserId');
  if (!postingId || !workerUserId) return { ok: false, scope: 'offer', code: 'VALIDATION' };
  const ctx = await managerContext(restaurantId);
  if (!ctx) return { ok: false, scope: 'offer', code: 'FORBIDDEN' };
  try {
    await marketplace().createOffer(ctx, { postingId, workerUserId });
  } catch (e) {
    return { ok: false, scope: 'offer', code: codeOf(e) };
  }
  revalidatePath(pathFor(restaurantId));
  return { ok: true, key: 'offered' };
}
