'use server';
// "Publicar como gig" (T1505): post an open schedule shift as a gig. The membership (OWNER/MANAGER of that restaurant)
// is resolved again in every exported action; Marketplace checks the token's tenant and Workforce refuses a shift of
// another restaurant (404), so a shift id from the form is never trusted on its own. Results carry codes only.
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { TipPolicy } from '@mesero/contracts';
import { AuthzError, requireMembership } from 'server/authz';
import { marketplace, restaurantContext, ServiceError, ServiceUnavailableError, type CallContext } from 'server/clients';
import { dollarsToCents } from './time';

const ID_RE = /^[0-9a-f-]{36}$/i;

export type ShiftGigResult = { ok: true; postingId: string } | { ok: false; code: string } | null;

export interface PostShiftAsGigInput {
  restaurantId: string;
  shiftId: string;
  hourlyRateCents: number;
  tipPolicyOverride?: TipPolicy;
  note?: string;
}

/**
 * Reusable entry point (editor, Cubrir turnos, "Sugerir semana"): posts `shiftId` as a gig at the given rate. Position
 * and times come from the shift. A repeat returns the live posting.
 */
export async function postShiftAsGig(input: PostShiftAsGigInput): Promise<Exclude<ShiftGigResult, null>> {
  if (
    typeof input?.restaurantId !== 'string' ||
    typeof input.shiftId !== 'string' ||
    !ID_RE.test(input.shiftId) ||
    !Number.isInteger(input.hourlyRateCents) ||
    input.hourlyRateCents < 1 ||
    (input.note !== undefined && (typeof input.note !== 'string' || input.note.length > 500)) ||
    (input.tipPolicyOverride !== undefined && !TipPolicy.safeParse(input.tipPolicyOverride).success)
  ) {
    return { ok: false, code: 'VALIDATION' };
  }
  let ctx: CallContext;
  try {
    const { user, membership } = await requireMembership(input.restaurantId, ['OWNER', 'MANAGER']);
    ctx = restaurantContext({ userId: user.id, restaurantId: input.restaurantId, role: membership.role });
  } catch (e) {
    if (e instanceof AuthzError) return { ok: false, code: 'FORBIDDEN' };
    throw e;
  }
  try {
    const posting = await marketplace().createPostingFromShift(ctx, {
      restaurantId: input.restaurantId,
      shiftId: input.shiftId,
      hourlyRateCents: input.hourlyRateCents,
      ...(input.tipPolicyOverride ? { tipPolicyOverride: input.tipPolicyOverride } : {}),
      ...(input.note ? { note: input.note } : {}),
    });
    revalidatePath(`/offers/${input.restaurantId}`);
    revalidatePath(`/schedule/${input.restaurantId}`);
    revalidatePath(`/fill-gaps/${input.restaurantId}`);
    return { ok: true, postingId: posting.id };
  } catch (e) {
    if (e instanceof ServiceError) return { ok: false, code: e.code };
    if (e instanceof ServiceUnavailableError) return { ok: false, code: 'UNAVAILABLE' };
    return { ok: false, code: 'UNAVAILABLE' };
  }
}

function text(fd: FormData, name: string): string | undefined {
  const v = fd.get(name);
  if (typeof v !== 'string') return undefined;
  const t = v.trim();
  return t === '' ? undefined : t;
}

/**
 * The confirmation form at /offers/<restaurantId>?shift=<id>. On success it redirects to Ofertas without `shift`, so the
 * page no longer looks for the shift (which is posted now) and shows the "Publicado como gig" notice instead.
 */
export async function postShiftAsGigAction(_prev: ShiftGigResult, formData: FormData): Promise<ShiftGigResult> {
  const cents = dollarsToCents(text(formData, 'rate') ?? '');
  const tip = text(formData, 'tipPolicy');
  if (cents === null) return { ok: false, code: 'VALIDATION' };
  const restaurantId = text(formData, 'restaurantId') ?? '';
  const result = await postShiftAsGig({
    restaurantId,
    shiftId: text(formData, 'shiftId') ?? '',
    hourlyRateCents: cents,
    ...(tip ? { tipPolicyOverride: tip as TipPolicy } : {}),
    ...(text(formData, 'note') ? { note: text(formData, 'note') } : {}),
  });
  if (!result.ok) return result;
  redirect(`/offers/${encodeURIComponent(restaurantId)}?posted=1`);
}
