'use server';
// Worker profile Server Actions (T602). The actor is ALWAYS the session user; the client receives only codes, never raw text.
import { PutProfileBody, type WorkerProfileDto } from '@mesero/contracts';
import { requireUser } from 'lib/session';
import { marketplace, ServiceError, ServiceUnavailableError, workerContext } from 'server/clients';

export type ProfileResult<T = void> = { ok: true; data: T } | { ok: false; code: string };

/** Maps any failure to a stable code. Raw service text is never returned. */
function failure(e: unknown): { ok: false; code: string } {
  if (e instanceof ServiceUnavailableError) return { ok: false, code: 'UNAVAILABLE' };
  if (e instanceof ServiceError) return { ok: false, code: e.code };
  return { ok: false, code: 'UNAVAILABLE' };
}

/** The caller's profile, or `data: null` when they have not saved one yet (404). */
export async function loadMyProfile(): Promise<ProfileResult<WorkerProfileDto | null>> {
  const user = await requireUser();
  try {
    const data = await marketplace().myProfile(workerContext(user.id));
    return { ok: true, data };
  } catch (e) {
    if (e instanceof ServiceError && e.status === 404) return { ok: true, data: null };
    return failure(e);
  }
}

/** Creates or replaces the caller's profile. The input is validated before any call. */
export async function saveMyProfile(input: unknown): Promise<ProfileResult<WorkerProfileDto>> {
  const user = await requireUser();
  const parsed = PutProfileBody.safeParse(input);
  if (!parsed.success) return { ok: false, code: 'INVALID_INPUT' };
  try {
    const data = await marketplace().putMyProfile(workerContext(user.id), parsed.data);
    return { ok: true, data };
  } catch (e) {
    return failure(e);
  }
}
