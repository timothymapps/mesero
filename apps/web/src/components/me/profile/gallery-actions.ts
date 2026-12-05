'use server';
// "Más fotos" in Mi perfil (T1701): up to 2 more photos next to the main one. The subject is always the session user;
// the client only sends a file, an image URL it already holds, or a new order of those URLs. Same upload pipeline as
// the main photo (type by magic bytes, at most 2 MB, re-encoded WebP without metadata, private store). The limit is
// enforced here and again by the contract; removed photos are retired, the ones still in use are kept.
import { MAX_GALLERY_PHOTOS, PutProfileBody, type WorkerProfileDto } from '@mesero/contracts';
import { requireUser } from 'lib/session';
import { marketplace, ServiceError, ServiceUnavailableError, workerContext } from 'server/clients';
import { uploadDeps } from 'server/uploads';
import { addToList, parseUrl, parseUrlList, removeFromList, reorderList, type ListChange } from 'server/uploads/lists';
import { retireImages, uploadImage } from 'server/uploads/service';
import { uploadIdsOf } from 'server/uploads/urls';
import type { ProfileResult } from './actions';

/** Maps any failure to a stable code. Raw service text is never returned. */
function failure(e: unknown): { ok: false; code: string } {
  if (e instanceof ServiceUnavailableError) return { ok: false, code: 'UNAVAILABLE' };
  if (e instanceof ServiceError) return { ok: false, code: e.code };
  return { ok: false, code: 'UNAVAILABLE' };
}

/** List codes as the profile's error codes ("NOT_FOUND" there means the profile itself). */
function listFailure(change: Exclude<ListChange, { ok: true }>): { ok: false; code: string } {
  return { ok: false, code: change.code === 'NOT_FOUND' ? 'PHOTO_NOT_FOUND' : change.code };
}

type GalleryChange = { ok: true; data: WorkerProfileDto; urls: string[] } | { ok: false; code: string };

/**
 * Loads the stored profile, applies `change` to its gallery and PUTs the whole profile back with only galleryUrls
 * changed (PUT replaces the profile). `urls` is the list that was sent, used to decide which uploads stay.
 */
async function changeGallery(userId: string, change: (current: readonly string[]) => ListChange): Promise<GalleryChange> {
  try {
    const ctx = workerContext(userId);
    const current = await marketplace().myProfile(ctx);
    const next = change(current.galleryUrls ?? []);
    if (!next.ok) return listFailure(next);
    const parsed = PutProfileBody.safeParse({ ...current, galleryUrls: next.urls });
    if (!parsed.success) return { ok: false, code: 'VALIDATION' };
    const data = await marketplace().putMyProfile(ctx, parsed.data);
    return { ok: true, data, urls: next.urls };
  } catch (e) {
    if (e instanceof ServiceError && e.status === 404) return { ok: false, code: 'NO_PROFILE' };
    return failure(e);
  }
}

/** "Añadir foto": one file (`photo`). A 3rd photo is refused with LIMIT_REACHED (the new upload is removed again). */
export async function uploadGalleryPhoto(form: FormData): Promise<ProfileResult<WorkerProfileDto>> {
  const user = await requireUser();
  if (!(form instanceof FormData)) return { ok: false, code: 'NO_FILE' };
  const out: { saved?: WorkerProfileDto } = {};
  const result = await uploadImage(uploadDeps(), {
    kind: 'GALLERY',
    subjectId: user.id,
    userId: user.id,
    file: form.get('photo'),
    save: async (url) => {
      const r = await changeGallery(user.id, (current) => addToList(current, url, MAX_GALLERY_PHOTOS));
      if (!r.ok) return r;
      out.saved = r.data;
      return { ok: true, inUse: r.urls };
    },
  });
  if (!result.ok) return { ok: false, code: result.code };
  return out.saved ? { ok: true, data: out.saved } : { ok: false, code: 'UNAVAILABLE' };
}

/** "Quitar": removes one of the caller's gallery photos; its upload is deleted, the other one is kept. */
export async function removeGalleryPhoto(url: unknown): Promise<ProfileResult<WorkerProfileDto>> {
  const user = await requireUser();
  const target = parseUrl(url);
  if (!target) return { ok: false, code: 'INVALID_INPUT' };
  const r = await changeGallery(user.id, (current) => removeFromList(current, target));
  if (!r.ok) return r;
  const deps = uploadDeps();
  await retireImages(deps, 'GALLERY', user.id, uploadIdsOf(r.urls, 'GALLERY', deps.origin));
  return { ok: true, data: r.data };
}

/** "Mover antes / después": the same photos in a new order (exactly the stored ones, or INVALID_INPUT). */
export async function reorderGalleryPhotos(urls: unknown): Promise<ProfileResult<WorkerProfileDto>> {
  const user = await requireUser();
  const order = parseUrlList(urls, MAX_GALLERY_PHOTOS);
  if (!order) return { ok: false, code: 'INVALID_INPUT' };
  const r = await changeGallery(user.id, (current) => reorderList(current, order));
  return r.ok ? { ok: true, data: r.data } : r;
}
