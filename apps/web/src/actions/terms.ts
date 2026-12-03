'use server';
// Explicit acceptance from /aceptar-terminos (T212). The user comes from the session; the version must be current.
import { redirect } from 'next/navigation';
import { TERMS_VERSION } from 'constants/legal';
import { db } from 'lib/db';
import { getSession } from 'lib/session';
import { safeNext } from '../components/auth/safe-next';
import { recordTermsAcceptance } from '../lib/terms-core';

export type AcceptTermsResult = { ok: false; code: 'UNAUTHENTICATED' | 'NOT_ACCEPTED' | 'STALE_VERSION' };

export async function acceptTermsAction(input: {
  accepted: unknown;
  version: unknown;
  next?: unknown;
}): Promise<AcceptTermsResult> {
  const user = await getSession();
  if (!user) return { ok: false, code: 'UNAUTHENTICATED' };
  if (input.accepted !== true) return { ok: false, code: 'NOT_ACCEPTED' };
  if (input.version !== TERMS_VERSION) return { ok: false, code: 'STALE_VERSION' };
  await recordTermsAcceptance(db(), user.id, TERMS_VERSION);
  redirect(safeNext(input.next) === '/' ? '/restaurants' : safeNext(input.next));
}
