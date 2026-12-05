'use server';

// "Fotos y menú" on restaurant settings (T1701). OWNER only, checked on every call. Up to 2 photos of the place and
// 1 menu photo, through the same upload pipeline as the logo (type by magic bytes, at most 2 MB, re-encoded WebP
// without metadata, private store). The limits are enforced inside the Core write (serialized per restaurant): a 3rd
// place photo or a 2nd menu is refused unless it replaces one. Replaced and removed uploads are retired; the ones still
// in use are kept. The change is carried to Marketplace by `core.restaurant.updated`.
import { MAX_PLACE_PHOTOS } from '@mesero/contracts';
import { esPR } from '@mesero/ui/i18n';
import { revalidatePath } from 'next/cache';
import { db } from 'lib/db';
import { AuthzError, requireOwner } from '../server/authz';
import { uploadDeps } from '../server/uploads';
import { addToList, parseUrl, removeFromList, type ListChange } from '../server/uploads/lists';
import { changeRestaurantImages, type RestaurantImages } from '../server/uploads/restaurant-images';
import { retireImages, uploadImage } from '../server/uploads/service';
import { uploadIdsOf } from '../server/uploads/urls';
import type { ActionFailure, ActionResult } from './restaurants';

export type RestaurantImageKind = 'PLACE' | 'MENU';
export type RestaurantPhotosResult = ActionResult<RestaurantImages>;

const E = esPR.owner.photos.errors;

function photosFailure(code: string): ActionFailure {
  const errors: Record<string, string | undefined> = E;
  return { ok: false, error: (Object.prototype.hasOwnProperty.call(errors, code) ? errors[code] : undefined) ?? E.generic };
}

function parseId(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 && value.length <= 100 ? value : null;
}

function parseKind(value: unknown): RestaurantImageKind | null {
  return value === 'PLACE' || value === 'MENU' ? value : null;
}

/** The list of `kind` the restaurant holds (the menu is a list of at most one). */
function listOf(images: RestaurantImages, kind: RestaurantImageKind): string[] {
  return kind === 'PLACE' ? images.placePhotoUrls : images.menuUrl ? [images.menuUrl] : [];
}

function withList(images: RestaurantImages, kind: RestaurantImageKind, change: ListChange) {
  if (!change.ok) return change;
  const next = kind === 'PLACE' ? { ...images, placePhotoUrls: change.urls } : { ...images, menuUrl: change.urls[0] ?? null };
  return { ok: true as const, next };
}

/** The owner's user id, or null (any authz failure). */
async function ownerOf(restaurantId: string): Promise<string | null> {
  try {
    const { user } = await requireOwner(restaurantId);
    return user.id;
  } catch (error) {
    if (error instanceof AuthzError) return null;
    throw error;
  }
}

/**
 * Uploads a photo of the place (`kind` PLACE) or the menu (MENU). The form sends one file (`photo`). Without
 * `replaceUrl` the image is added (refused with LIMIT_REACHED when the list is full: 2 place photos, 1 menu); with it,
 * the new image takes that one's place and the old upload is deleted.
 */
export async function uploadRestaurantImage(
  restaurantId: unknown,
  kind: unknown,
  form: FormData,
  replaceUrl?: unknown,
): Promise<RestaurantPhotosResult> {
  const id = parseId(restaurantId);
  const k = parseKind(kind);
  const replace = replaceUrl == null ? null : parseUrl(replaceUrl);
  if (!id || !k || (replaceUrl != null && !replace)) return { ok: false, error: esPR.owner.errors.invalid };
  const userId = await ownerOf(id);
  if (!userId) return { ok: false, error: esPR.owner.errors.forbidden };
  if (!(form instanceof FormData)) return photosFailure('NO_FILE');

  const max = k === 'PLACE' ? MAX_PLACE_PHOTOS : 1;
  const prisma = db();
  const out: { images?: RestaurantImages } = {};
  const result = await uploadImage(uploadDeps(), {
    kind: k,
    subjectId: id,
    userId,
    file: form.get('photo'),
    save: async (url) => {
      const r = await changeRestaurantImages(prisma, id, (current) => withList(current, k, addToList(listOf(current, k), url, max, replace)));
      if (!r.ok) return r;
      out.images = r.images;
      return { ok: true, inUse: listOf(r.images, k) };
    },
  });
  if (!result.ok) return photosFailure(result.code);
  if (!out.images) return photosFailure('generic');
  revalidatePath(`/restaurants/${id}/settings`);
  return { ok: true, ...out.images };
}

/** "Quitar": removes one photo of the place or the menu; its upload is deleted, the others are kept. */
export async function removeRestaurantImage(restaurantId: unknown, kind: unknown, url: unknown): Promise<RestaurantPhotosResult> {
  const id = parseId(restaurantId);
  const k = parseKind(kind);
  const target = parseUrl(url);
  if (!id || !k || !target) return { ok: false, error: esPR.owner.errors.invalid };
  if (!(await ownerOf(id))) return { ok: false, error: esPR.owner.errors.forbidden };

  const r = await changeRestaurantImages(db(), id, (current) => withList(current, k, removeFromList(listOf(current, k), target)));
  if (!r.ok) return photosFailure(r.code);
  const deps = uploadDeps();
  await retireImages(deps, k, id, uploadIdsOf(listOf(r.images, k), k, deps.origin));
  revalidatePath(`/restaurants/${id}/settings`);
  return { ok: true, ...r.images };
}
