// Photo and logo uploads (T1104): the upload flow, the "old blob is deleted on replace" step, and the image route's
// access check. Everything is injected (repo, Blob store, clock, the marketplace visibility question), so tests run on
// fakes with no network. Callers (Server Actions, the route handler) authenticate and authorize the subject first.
// T1701: kinds with several images (the worker gallery, the photos of the place) keep every upload still in use when
// one is added or removed; only uploads no longer referenced are retired.
import { randomUUID } from 'node:crypto';
import type { BlobStore } from './blob';
import { checkUpload, LARGE_OUTPUT_SIZE_PX, MENU_OUTPUT_SIZE_PX, OUTPUT_SIZE_PX, reencodeToWebp } from './image';
import { UPLOAD_LIMIT_PER_HOUR, type ImageRepo, type StoredImageRef } from './repo';
import {
  blobPathname,
  imageRouteUrl,
  isImageRouteKind,
  isProtectedImageUrl,
  isUploadId,
  KIND_OF_ROUTE,
  parseImageRouteUrl,
  uploadIdsOf,
  type ImageKindValue,
} from './urls';

/** Largest side of the stored WebP per kind: avatars stay small; images shown full size are larger (T1701). */
export const OUTPUT_SIZE_OF_KIND: Record<ImageKindValue, number> = {
  PHOTO: OUTPUT_SIZE_PX,
  LOGO: OUTPUT_SIZE_PX,
  GALLERY: LARGE_OUTPUT_SIZE_PX,
  PLACE: LARGE_OUTPUT_SIZE_PX,
  MENU: MENU_OUTPUT_SIZE_PX,
};

/** Kinds any signed-in user may see (the restaurant's public face). The others are worker photos. */
const RESTAURANT_KINDS: ReadonlySet<ImageKindValue> = new Set(['LOGO', 'PLACE', 'MENU']);

export interface UploadDeps {
  repo: ImageRepo;
  /** null when BLOB_READ_WRITE_TOKEN is not set: uploads are disabled. */
  blob: BlobStore | null;
  /** The web app's origin (APP_URL): stored URLs are `<origin>/api/images/<kind>/<id>`. */
  origin: string;
  now: () => Date;
  newId?: () => string;
  limitPerHour?: number;
  /** Value-free diagnostics (codes and pathnames only). */
  log?: (message: string) => void;
}

export type UploadFailure =
  | 'UPLOADS_DISABLED'
  | 'NO_FILE'
  | 'TOO_LARGE'
  | 'BAD_TYPE'
  | 'RATE_LIMITED'
  | 'UNAVAILABLE';

export type UploadResult = { ok: true; url: string } | { ok: false; code: UploadFailure | string };

/**
 * What `save` answers. `inUse`: every image URL of this kind the subject holds after the save (the new one may be
 * left out: it is always kept). Uploads of this kind not in it are retired. Absent: only the new upload is kept
 * (single-image kinds: photo, logo, menu).
 */
export type SaveResult = { ok: true; inUse?: readonly (string | null | undefined)[] } | { ok: false; code: string };

export interface UploadInput {
  kind: ImageKindValue;
  /** The worker (PHOTO, GALLERY) or restaurant (LOGO, PLACE, MENU) the image belongs to. Already authorized. */
  subjectId: string;
  /** The signed-in user: the rate limit is per uploader. */
  userId: string;
  file: unknown;
  /**
   * Saves the new URL on the profile / restaurant, and enforces the kind's limit there (a full gallery answers
   * `{ ok: false }`). On failure the new blob is removed again.
   */
  save: (url: string) => Promise<SaveResult>;
}

/**
 * Checks the file (size, type by magic bytes), applies the per-user limit, re-encodes to WebP (512 px for photos and
 * logos, larger for gallery, place and menu images), stores it under a random private pathname, saves
 * `<origin>/api/images/<kind>/<id>` through `save`, then deletes the subject's uploads of this kind no longer in use.
 */
export async function uploadImage(deps: UploadDeps, input: UploadInput): Promise<UploadResult> {
  const { repo, blob } = deps;
  if (!blob) return { ok: false, code: 'UPLOADS_DISABLED' };

  const checked = await checkUpload(input.file);
  if (!checked.ok) return { ok: false, code: checked.code };

  const id = (deps.newId ?? randomUUID)();
  const now = deps.now();
  const reserved = await repo.reserve(
    { id, kind: input.kind, subjectId: input.subjectId, uploadedBy: input.userId, now },
    deps.limitPerHour ?? UPLOAD_LIMIT_PER_HOUR,
  );
  if (!reserved) return { ok: false, code: 'RATE_LIMITED' };

  let webp: Buffer;
  try {
    webp = await reencodeToWebp(checked.bytes, OUTPUT_SIZE_OF_KIND[input.kind]);
  } catch {
    await repo.markDeleted([id], deps.now());
    return { ok: false, code: 'BAD_TYPE' };
  }

  const pathname = blobPathname(input.kind, id);
  try {
    await blob.put(pathname, webp);
  } catch {
    deps.log?.(`[uploads] put failed for ${pathname}`);
    await repo.markDeleted([id], deps.now());
    return { ok: false, code: 'UNAVAILABLE' };
  }

  const url = imageRouteUrl(deps.origin, input.kind, id);
  let saved: SaveResult;
  try {
    saved = await input.save(url);
  } catch {
    saved = { ok: false, code: 'UNAVAILABLE' };
  }
  if (!saved.ok) {
    await blob.del([pathname]).catch(() => deps.log?.(`[uploads] could not remove unsaved ${pathname}`));
    await repo.markDeleted([id], deps.now());
    return { ok: false, code: saved.code };
  }

  const keep = [id, ...uploadIdsOf(saved.inUse ?? [], input.kind, deps.origin)];
  await retireImages(deps, input.kind, input.subjectId, keep);
  return { ok: true, url };
}

/**
 * Deletes the subject's uploads of `kind` other than `keep`: one id, a set of ids (kinds with several images: every
 * one still in use), or null for all of them. Runs after a replace, after "Quitar foto" and after switching to the
 * Google photo. A blob that cannot be deleted stays recorded as live, so the next replace tries again. No-op when
 * uploads are disabled.
 */
export async function retireImages(
  deps: Pick<UploadDeps, 'repo' | 'blob' | 'now' | 'log'>,
  kind: ImageKindValue,
  subjectId: string,
  keep: string | null | readonly string[],
): Promise<void> {
  if (!deps.blob) return;
  const kept = new Set<string>(keep === null ? [] : typeof keep === 'string' ? [keep] : keep);
  const old = (await deps.repo.liveFor(kind, subjectId)).filter((r) => !kept.has(r.id));
  if (old.length === 0) return;
  try {
    await deps.blob.del(old.map((r) => blobPathname(r.kind, r.id)));
  } catch {
    deps.log?.(`[uploads] could not delete ${old.length} replaced ${kind.toLowerCase()} blob(s)`);
    return;
  }
  await deps.repo.markDeleted(
    old.map((r) => r.id),
    deps.now(),
  );
}

/**
 * A photoUrl / logoUrl a client asks to save: true when it is not an upload (other image rules still apply), or when it
 * is a live upload of this kind that belongs to `subjectId`. Stops a profile or restaurant from pointing at someone
 * else's upload (which a later replace would otherwise treat as its own).
 */
export async function isOwnUploadOrExternal(
  deps: Pick<UploadDeps, 'repo' | 'origin'>,
  url: string,
  kind: ImageKindValue,
  subjectId: string,
): Promise<boolean> {
  if (!isProtectedImageUrl(url)) return true;
  const ref = parseImageRouteUrl(url, deps.origin);
  if (!ref || ref.kind !== kind) return false;
  const row = await deps.repo.find(kind, ref.id);
  return row !== null && row.subjectId === subjectId;
}

// ---- serving ----

export interface ManagedRestaurant {
  restaurantId: string;
  role: 'OWNER' | 'MANAGER';
}

export interface AccessDeps {
  /** The user's ACTIVE OWNER or MANAGER memberships. */
  managedRestaurants: (userId: string) => Promise<ManagedRestaurant[]>;
  /** Marketplace: may this restaurant see the worker's card? Asked with the viewer's membership in that restaurant. */
  workerVisibleTo: (membership: ManagedRestaurant & { userId: string }, workerUserId: string) => Promise<boolean>;
}

/** Most restaurants checked per photo request (each is one marketplace call; owners rarely run more than a few). */
export const MAX_RESTAURANTS_CHECKED = 10;

/**
 * Logos, photos of the place and menus (T1701): any signed-in user. Worker photos and gallery photos (T1701): the
 * worker, and OWNER/MANAGER of a restaurant that has an offer, application or match with the worker, or that can find
 * the worker (discoverable, not blocked).
 */
export async function canViewImage(deps: AccessDeps, viewerUserId: string, image: StoredImageRef): Promise<boolean> {
  if (RESTAURANT_KINDS.has(image.kind)) return true;
  if (image.subjectId === viewerUserId) return true;
  const restaurants = (await deps.managedRestaurants(viewerUserId)).slice(0, MAX_RESTAURANTS_CHECKED);
  for (const m of restaurants) {
    try {
      if (await deps.workerVisibleTo({ ...m, userId: viewerUserId }, image.subjectId)) return true;
    } catch {
      // Marketplace unavailable: treat as not visible (the page shows initials).
    }
  }
  return false;
}

export const IMAGE_HEADERS = {
  'content-type': 'image/webp',
  'cache-control': 'private, max-age=300',
  'x-content-type-options': 'nosniff',
} as const;

function notFound(): Response {
  return new Response('Not found', {
    status: 404,
    headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' },
  });
}

/**
 * GET /api/images/<kind>/<id>. Every refusal is the same 404 (signed out, unknown id, replaced image, no access,
 * uploads disabled), so the route does not reveal whether an image exists.
 */
export async function serveImage(
  deps: { repo: ImageRepo; blob: BlobStore | null; access: AccessDeps },
  viewer: { id: string } | null,
  kindParam: string,
  idParam: string,
): Promise<Response> {
  if (!viewer || !deps.blob) return notFound();
  if (!isImageRouteKind(kindParam) || !isUploadId(idParam)) return notFound();
  const image = await deps.repo.find(KIND_OF_ROUTE[kindParam], idParam);
  if (!image) return notFound();
  if (!(await canViewImage(deps.access, viewer.id, image))) return notFound();
  let stream: ReadableStream<Uint8Array> | null;
  try {
    stream = await deps.blob.get(blobPathname(image.kind, image.id));
  } catch {
    stream = null;
  }
  if (!stream) return notFound();
  return new Response(stream, { status: 200, headers: IMAGE_HEADERS });
}
