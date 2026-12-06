'use server';
// Time off and shift swaps (T1505), on Workforce's request APIs. Every exported action re-checks the session and the
// membership for the restaurant named in the form (requireMembership): staff actions need any ACTIVE membership,
// decisions need OWNER or MANAGER. The token's tenant is that restaurant, so Workforce answers another restaurant's
// request with 404; Workforce also keeps a person from deciding their own request and limits cancelling to the
// requester. Results carry codes only (messages.ts turns them into copy).
import { revalidatePath } from 'next/cache';
import { AuthzError, requireMembership } from 'server/authz';
import { restaurantContext, ServiceError, ServiceUnavailableError, workforce, type CallContext } from 'server/clients';
import { timeOffWindow } from './dates';

export type RequestResultKey = 'requested' | 'cancelled' | 'swapRequested' | 'swapCancelled' | 'approved' | 'denied';
export type RequestResult = { ok: true; key: RequestResultKey } | { ok: false; code: string } | null;

const ID_RE = /^[0-9a-f-]{36}$/i;
const MANAGER_ROLES = ['OWNER', 'MANAGER'] as const;

function text(fd: FormData, name: string): string | undefined {
  const v = fd.get(name);
  if (typeof v !== 'string') return undefined;
  const t = v.trim();
  return t === '' ? undefined : t;
}

function failure(e: unknown): { ok: false; code: string } {
  if (e instanceof ServiceError) return { ok: false, code: e.code };
  if (e instanceof ServiceUnavailableError) return { ok: false, code: 'UNAVAILABLE' };
  if (e instanceof AuthzError) return { ok: false, code: 'FORBIDDEN' };
  return { ok: false, code: 'UNAVAILABLE' };
}

/** The caller's context in `restaurantId` (any ACTIVE role, or only `roles`), or null. */
async function contextFor(restaurantId: string, roles?: readonly ('OWNER' | 'MANAGER' | 'STAFF')[]): Promise<CallContext | null> {
  if (!restaurantId) return null;
  try {
    const { user, membership } = await requireMembership(restaurantId, roles);
    return restaurantContext({ userId: user.id, restaurantId, role: membership.role });
  } catch (e) {
    if (e instanceof AuthzError) return null;
    throw e;
  }
}

function refresh(restaurantId: string): void {
  revalidatePath('/me/time-off');
  revalidatePath(`/schedule/${restaurantId}/requests`);
  revalidatePath(`/schedule/${restaurantId}`);
}

/** Staff: ask for whole days off (Puerto Rico dates, last day included), with an optional private reason. */
export async function requestTimeOffAction(_prev: RequestResult, formData: FormData): Promise<RequestResult> {
  const restaurantId = text(formData, 'restaurantId') ?? '';
  const window = timeOffWindow(text(formData, 'from') ?? '', text(formData, 'to') ?? '');
  const reason = text(formData, 'reason');
  if (!window || (reason && reason.length > 500)) return { ok: false, code: 'VALIDATION' };
  const ctx = await contextFor(restaurantId);
  if (!ctx) return { ok: false, code: 'FORBIDDEN' };
  try {
    await workforce().createTimeOff(ctx, { restaurantId, ...window, ...(reason ? { reason } : {}) });
  } catch (e) {
    return failure(e);
  }
  refresh(restaurantId);
  return { ok: true, key: 'requested' };
}

/** Staff: withdraw one of their own pending requests. */
export async function cancelTimeOffAction(_prev: RequestResult, formData: FormData): Promise<RequestResult> {
  const restaurantId = text(formData, 'restaurantId') ?? '';
  const id = text(formData, 'id') ?? '';
  if (!ID_RE.test(id)) return { ok: false, code: 'VALIDATION' };
  const ctx = await contextFor(restaurantId);
  if (!ctx) return { ok: false, code: 'FORBIDDEN' };
  try {
    await workforce().cancelTimeOff(ctx, id);
  } catch (e) {
    return failure(e);
  }
  refresh(restaurantId);
  return { ok: true, key: 'cancelled' };
}

/** Staff: offer one of their shifts to a colleague; a manager approves it. */
export async function requestSwapAction(_prev: RequestResult, formData: FormData): Promise<RequestResult> {
  const restaurantId = text(formData, 'restaurantId') ?? '';
  const shiftId = text(formData, 'shiftId') ?? '';
  const toStaffId = text(formData, 'toStaffId') ?? '';
  if (!ID_RE.test(shiftId) || !ID_RE.test(toStaffId)) return { ok: false, code: 'VALIDATION' };
  const ctx = await contextFor(restaurantId);
  if (!ctx) return { ok: false, code: 'FORBIDDEN' };
  try {
    await workforce().createSwap(ctx, { shiftId, toStaffId });
  } catch (e) {
    return failure(e);
  }
  refresh(restaurantId);
  return { ok: true, key: 'swapRequested' };
}

/** Staff: withdraw a pending swap they asked for. */
export async function cancelSwapAction(_prev: RequestResult, formData: FormData): Promise<RequestResult> {
  const restaurantId = text(formData, 'restaurantId') ?? '';
  const id = text(formData, 'id') ?? '';
  if (!ID_RE.test(id)) return { ok: false, code: 'VALIDATION' };
  const ctx = await contextFor(restaurantId);
  if (!ctx) return { ok: false, code: 'FORBIDDEN' };
  try {
    await workforce().cancelSwap(ctx, id);
  } catch (e) {
    return failure(e);
  }
  refresh(restaurantId);
  return { ok: true, key: 'swapCancelled' };
}

function decisionOf(formData: FormData): 'APPROVED' | 'DENIED' | null {
  const d = text(formData, 'decision');
  return d === 'APPROVED' || d === 'DENIED' ? d : null;
}

/** Owner/manager: approve or deny a pending time off request. */
export async function decideTimeOffAction(_prev: RequestResult, formData: FormData): Promise<RequestResult> {
  const restaurantId = text(formData, 'restaurantId') ?? '';
  const id = text(formData, 'id') ?? '';
  const decision = decisionOf(formData);
  if (!ID_RE.test(id) || !decision) return { ok: false, code: 'VALIDATION' };
  const ctx = await contextFor(restaurantId, MANAGER_ROLES);
  if (!ctx) return { ok: false, code: 'FORBIDDEN' };
  try {
    await workforce().decideTimeOff(ctx, id, decision);
  } catch (e) {
    return failure(e);
  }
  refresh(restaurantId);
  return { ok: true, key: decision === 'APPROVED' ? 'approved' : 'denied' };
}

/** Owner/manager: approve (moves the shift to the colleague) or deny a pending swap. */
export async function decideSwapAction(_prev: RequestResult, formData: FormData): Promise<RequestResult> {
  const restaurantId = text(formData, 'restaurantId') ?? '';
  const id = text(formData, 'id') ?? '';
  const decision = decisionOf(formData);
  if (!ID_RE.test(id) || !decision) return { ok: false, code: 'VALIDATION' };
  const ctx = await contextFor(restaurantId, MANAGER_ROLES);
  if (!ctx) return { ok: false, code: 'FORBIDDEN' };
  try {
    await workforce().decideSwap(ctx, id, decision);
  } catch (e) {
    return failure(e);
  }
  refresh(restaurantId);
  return { ok: true, key: decision === 'APPROVED' ? 'approved' : 'denied' };
}
