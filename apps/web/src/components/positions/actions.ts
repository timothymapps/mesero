'use server';
// Owner/manager position actions (T1001). The membership is resolved again here: a restaurantId from the form is never trusted.
// Results carry codes only; the client maps them to Spanish copy (messages.ts).
import { revalidatePath } from 'next/cache';
import { CreatePositionBody, PositionCode, UpdatePositionBody } from '@mesero/contracts';
import { AuthzError, requireMembership } from 'server/authz';
import { restaurantContext, ServiceError, ServiceUnavailableError, workforce, type CallContext } from 'server/clients';
import type { PositionResult } from './messages';
import { missingCommonPositions } from './rules';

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
  return `/restaurants/${restaurantId}/positions`;
}

export async function createPositionAction(_prev: PositionResult, formData: FormData): Promise<PositionResult> {
  const restaurantId = text(formData, 'restaurantId') ?? '';
  const code = PositionCode.safeParse(text(formData, 'code'));
  const body = CreatePositionBody.safeParse({ restaurantId, code: code.success ? code.data : undefined, name: text(formData, 'name') });
  if (!body.success) return { ok: false, code: 'VALIDATION' };

  const ctx = await managerContext(restaurantId);
  if (!ctx) return { ok: false, code: 'FORBIDDEN' };
  try {
    await workforce().createPosition(ctx, body.data);
  } catch (e) {
    return { ok: false, code: codeOf(e) };
  }
  revalidatePath(pathFor(restaurantId));
  return { ok: true, key: 'created' };
}

/**
 * Creates the common positions that are missing. Lists first (archived included), so a second click creates nothing.
 * A CONFLICT on one create is treated as already present.
 */
export async function addCommonPositionsAction(_prev: PositionResult, formData: FormData): Promise<PositionResult> {
  const restaurantId = text(formData, 'restaurantId') ?? '';
  const ctx = await managerContext(restaurantId);
  if (!ctx) return { ok: false, code: 'FORBIDDEN' };

  let added = 0;
  let failure: string | null = null;
  try {
    const { items } = await workforce().listPositions(ctx, { restaurantId, includeArchived: true });
    for (const position of missingCommonPositions(items)) {
      try {
        await workforce().createPosition(ctx, { restaurantId, code: position.code, name: position.name });
        added += 1;
      } catch (e) {
        if (!(e instanceof ServiceError && e.code === 'CONFLICT')) throw e;
      }
    }
  } catch (e) {
    failure = codeOf(e);
  }
  revalidatePath(pathFor(restaurantId));
  return failure ? { ok: false, code: failure } : { ok: true, key: 'common', added };
}

export async function renamePositionAction(_prev: PositionResult, formData: FormData): Promise<PositionResult> {
  const restaurantId = text(formData, 'restaurantId') ?? '';
  const positionId = text(formData, 'positionId');
  const body = UpdatePositionBody.safeParse({ name: text(formData, 'name') });
  if (!positionId || !body.success) return { ok: false, code: 'VALIDATION' };

  const ctx = await managerContext(restaurantId);
  if (!ctx) return { ok: false, code: 'FORBIDDEN' };
  try {
    await workforce().updatePosition(ctx, positionId, body.data);
  } catch (e) {
    return { ok: false, code: codeOf(e) };
  }
  revalidatePath(pathFor(restaurantId));
  return { ok: true, key: 'renamed' };
}

/** Archive (`archived=true`) or restore (`archived=false`) a position. Shifts keep their position either way. */
export async function setPositionArchivedAction(_prev: PositionResult, formData: FormData): Promise<PositionResult> {
  const restaurantId = text(formData, 'restaurantId') ?? '';
  const positionId = text(formData, 'positionId');
  const flag = text(formData, 'archived');
  if (!positionId || (flag !== 'true' && flag !== 'false')) return { ok: false, code: 'VALIDATION' };
  const archived = flag === 'true';

  const ctx = await managerContext(restaurantId);
  if (!ctx) return { ok: false, code: 'FORBIDDEN' };
  try {
    await workforce().updatePosition(ctx, positionId, { archived });
  } catch (e) {
    return { ok: false, code: codeOf(e) };
  }
  revalidatePath(pathFor(restaurantId));
  return { ok: true, key: archived ? 'archived' : 'restored' };
}
