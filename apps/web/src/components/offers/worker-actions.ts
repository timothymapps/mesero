'use server';
// Worker offer and application actions (T610). The actor is always the session user, never a form field.
import { revalidatePath } from 'next/cache';
import { CreateApplicationBody } from '@mesero/contracts';
import { requireUser } from 'lib/session';
import { marketplace, ServiceError, ServiceUnavailableError, workerContext } from 'server/clients';
import type { ActionResult } from './messages';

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

/** Accept or decline an incoming offer. An accept can create a match; its status is returned for the copy. */
export async function respondToOfferAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  const user = await requireUser();
  const offerId = text(formData, 'offerId');
  const action = text(formData, 'action');
  if (!offerId || (action !== 'ACCEPT' && action !== 'DECLINE')) return { ok: false, scope: 'workerResponse', code: 'VALIDATION' };
  try {
    const res = await marketplace().respondToOffer(workerContext(user.id), offerId, action);
    revalidatePath('/applications');
    if (action === 'DECLINE') return { ok: true, key: 'declined' };
    return {
      ok: true,
      key: 'accepted',
      matchStatus: res.match ? res.match.status : null,
      ...(res.match?.failureReason ? { matchReason: res.match.failureReason } : {}),
    };
  } catch (e) {
    return { ok: false, scope: 'workerResponse', code: codeOf(e) };
  }
}

/** Apply to a public posting. Marketplace requires a profile first (UNPROCESSABLE). */
export async function applyToPostingAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  const user = await requireUser();
  const parsed = CreateApplicationBody.safeParse({ postingId: text(formData, 'postingId') });
  if (!parsed.success) return { ok: false, scope: 'apply', code: 'VALIDATION' };
  try {
    await marketplace().apply(workerContext(user.id), parsed.data);
  } catch (e) {
    return { ok: false, scope: 'apply', code: codeOf(e) };
  }
  revalidatePath('/applications');
  return { ok: true, key: 'applied' };
}
