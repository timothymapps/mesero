'use server';
// Worker profile Server Actions (T602). The actor is ALWAYS the session user; the client receives only codes, never raw text.
import { PutProfileBody, type WorkerProfileDto } from '@mesero/contracts';
import { requireUser } from 'lib/session';
import { marketplace, ServiceError, ServiceUnavailableError, workerContext } from 'server/clients';
import { googlePhotoOf } from './google-photo';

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

/**
 * Sets the caller's photo to their Google photo (T1102). Takes no input: the URL is read from the session user's row
 * and checked by the image policy, so nothing the client sends can choose it.
 */
export async function applyGooglePhoto(): Promise<ProfileResult<WorkerProfileDto>> {
  const user = await requireUser();
  const photoUrl = await googlePhotoOf(user.id);
  if (!photoUrl) return { ok: false, code: 'NO_GOOGLE_PHOTO' };
  return replacePhoto(user.id, photoUrl);
}

/** Clears the caller's photo (T1102). */
export async function removeProfilePhoto(): Promise<ProfileResult<WorkerProfileDto>> {
  const user = await requireUser();
  return replacePhoto(user.id, null);
}

/**
 * PUT /profile/me replaces the whole profile, so the stored profile is loaded and sent back with only photoUrl
 * changed. Fields the input schema does not accept (userId, phoneVerified, rating) are stripped by the parse.
 */
async function replacePhoto(userId: string, photoUrl: string | null): Promise<ProfileResult<WorkerProfileDto>> {
  try {
    const ctx = workerContext(userId);
    const current = await marketplace().myProfile(ctx);
    const parsed = PutProfileBody.safeParse({ ...current, photoUrl });
    if (!parsed.success) return { ok: false, code: 'VALIDATION' };
    const data = await marketplace().putMyProfile(ctx, parsed.data);
    return { ok: true, data };
  } catch (e) {
    if (e instanceof ServiceError && e.status === 404) return { ok: false, code: 'NO_PROFILE' };
    return failure(e);
  }
}
