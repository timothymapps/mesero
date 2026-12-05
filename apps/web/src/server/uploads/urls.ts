// Image route URLs (T1104). A stored photoUrl / logoUrl that points at an upload is the app's own route,
// `<web origin>/api/images/<kind>/<id>`; the private Blob URL never leaves web. Pure helpers (no env, no I/O) so
// public pages and client components can use them too. T1701 adds the worker gallery and the restaurant's photos of
// the place and its menu.

export const IMAGE_ROUTE_KINDS = ['photos', 'logos', 'gallery', 'places', 'menus'] as const;
export type ImageRouteKind = (typeof IMAGE_ROUTE_KINDS)[number];
export type ImageKindValue = 'PHOTO' | 'LOGO' | 'GALLERY' | 'PLACE' | 'MENU';

export const KIND_OF_ROUTE: Record<ImageRouteKind, ImageKindValue> = {
  photos: 'PHOTO',
  logos: 'LOGO',
  gallery: 'GALLERY',
  places: 'PLACE',
  menus: 'MENU',
};
export const ROUTE_OF_KIND: Record<ImageKindValue, ImageRouteKind> = {
  PHOTO: 'photos',
  LOGO: 'logos',
  GALLERY: 'gallery',
  PLACE: 'places',
  MENU: 'menus',
};

const ROUTE_PREFIX = '/api/images/';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function isImageRouteKind(value: string): value is ImageRouteKind {
  return (IMAGE_ROUTE_KINDS as readonly string[]).includes(value);
}

/** Upload ids are lower-case v4 UUIDs (crypto.randomUUID). Anything else is not an upload. */
export function isUploadId(value: string): boolean {
  return UUID.test(value);
}

/** `<origin>/api/images/<kind>/<id>`. */
export function imageRouteUrl(origin: string, kind: ImageKindValue, id: string): string {
  return `${new URL(origin).origin}${ROUTE_PREFIX}${ROUTE_OF_KIND[kind]}/${id}`;
}

/** The private Blob pathname of an upload: `<route kind>/<id>.webp` (`photos/`, `logos/`, `gallery/`, `places/`, `menus/`). */
export function blobPathname(kind: ImageKindValue, id: string): string {
  return `${ROUTE_OF_KIND[kind]}/${id}.webp`;
}

/** `{ kind, id }` when `url` is this app's image route (same origin as `origin`), otherwise null. */
export function parseImageRouteUrl(url: string | null | undefined, origin: string): { kind: ImageKindValue; id: string } | null {
  if (!url) return null;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.origin !== new URL(origin).origin || parsed.search || parsed.hash) return null;
  if (!parsed.pathname.startsWith(ROUTE_PREFIX)) return null;
  const [kind, id, ...rest] = parsed.pathname.slice(ROUTE_PREFIX.length).split('/');
  if (rest.length > 0 || !kind || !id || !isImageRouteKind(kind) || !isUploadId(id)) return null;
  return { kind: KIND_OF_ROUTE[kind], id };
}

/** Ids of the uploads of `kind` among `urls` (this app's image route only); external URLs and other kinds are skipped. */
export function uploadIdsOf(urls: readonly (string | null | undefined)[], kind: ImageKindValue, origin: string): string[] {
  const ids: string[] = [];
  for (const url of urls) {
    const ref = parseImageRouteUrl(url, origin);
    if (ref?.kind === kind) ids.push(ref.id);
  }
  return ids;
}

/** True for any URL whose path is under /api/images/ (on any host): an upload, never shown to signed-out visitors. */
export function isProtectedImageUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  try {
    return new URL(url).pathname.startsWith(ROUTE_PREFIX);
  } catch {
    return false;
  }
}

/**
 * The image a page may show: unchanged for signed-in viewers; for signed-out visitors an upload becomes null (they
 * see initials) because the image route answers 404 without a session and the URL itself should not be handed out.
 */
export function visibleImageUrl(url: string | null | undefined, signedIn: boolean): string | null {
  if (!url) return null;
  return signedIn || !isProtectedImageUrl(url) ? url : null;
}

/** `visibleImageUrl` for a list (T1701): uploads are dropped for signed-out visitors. */
export function visibleImageUrls(urls: readonly string[] | null | undefined, signedIn: boolean): string[] {
  return (urls ?? []).filter((url) => visibleImageUrl(url, signedIn) !== null);
}
