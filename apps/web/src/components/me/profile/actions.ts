'use server';
// Worker profile Server Actions (T602). The actor is ALWAYS the session user; the client receives only codes, never raw text.
import { BIO_PHONE_MESSAGE, PutProfileBody, type WorkerProfileDto } from '@mesero/contracts';
import { requireUser } from 'lib/session';
import { marketplace, ServiceError, ServiceUnavailableError, workerContext } from 'server/clients';
import { uploadDeps } from 'server/uploads';
import { isOwnUploadOrExternal, retireImages, uploadImage } from 'server/uploads/service';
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
  if (!parsed.success) {
    // T1705 review: a phone number in "Sobre mí" has its own message (no phone to the restaurants; see phone-text.ts).
    const bioPhone = parsed.error.issues.some((i) => i.path[0] === 'bio' && i.message === BIO_PHONE_MESSAGE);
    return { ok: false, code: bioPhone ? 'BIO_PHONE' : 'INVALID_INPUT' };
  }
  // An uploaded photo URL is accepted only when it is the caller's own upload (T1104).
  const photoUrl = parsed.data.photoUrl;
  if (photoUrl && !(await isOwnUploadOrExternal(uploadDeps(), photoUrl, 'PHOTO', user.id))) {
    return { ok: false, code: 'INVALID_INPUT' };
  }
  // Gallery photos (T1701) follow the same rule: only the caller's own gallery uploads.
  for (const url of parsed.data.galleryUrls ?? []) {
    if (!(await isOwnUploadOrExternal(uploadDeps(), url, 'GALLERY', user.id))) return { ok: false, code: 'INVALID_INPUT' };
  }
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
  const result = await replacePhoto(user.id, photoUrl);
  if (result.ok) await retireImages(uploadDeps(), 'PHOTO', user.id, null);
  return result;
}

/** Clears the caller's photo (T1102); an uploaded photo's blob is deleted too (T1104). */
export async function removeProfilePhoto(): Promise<ProfileResult<WorkerProfileDto>> {
  const user = await requireUser();
  const result = await replacePhoto(user.id, null);
  if (result.ok) await retireImages(uploadDeps(), 'PHOTO', user.id, null);
  return result;
}

/**
 * "Subir foto" (T1104). The form sends one file (`photo`); the subject is always the session user. The image is
 * checked (type by magic bytes, at most 2 MB), re-encoded to 512 px WebP and stored privately; the profile then holds
 * the app's own image URL, and the previous upload is deleted. Works for phone-only accounts too.
 */
export async function uploadProfilePhoto(form: FormData): Promise<ProfileResult<WorkerProfileDto>> {
  const user = await requireUser();
  if (!(form instanceof FormData)) return { ok: false, code: 'NO_FILE' };
  const out: { saved?: WorkerProfileDto } = {};
  const result = await uploadImage(uploadDeps(), {
    kind: 'PHOTO',
    subjectId: user.id,
    userId: user.id,
    file: form.get('photo'),
    save: async (url) => {
      const r = await replacePhoto(user.id, url);
      if (!r.ok) return r;
      out.saved = r.data;
      return { ok: true };
    },
  });
  if (!result.ok) return { ok: false, code: result.code };
  return out.saved ? { ok: true, data: out.saved } : { ok: false, code: 'UNAVAILABLE' };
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
