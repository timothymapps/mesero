// Image URL rule (T1100). Worker photos and restaurant logos are rendered as <img> in other people's browsers, so a
// stored URL must point at a host we trust: no arbitrary third-party images, no tracking pixels, no `javascript:` or
// `data:` URLs. Contracts cannot read env, so the rule comes in two layers:
//   - `ImageUrl`: env-free shape check used by input contracts (https URL, or http(s)://localhost; no credentials).
//   - `isAllowedImageUrl(url, policy)` / `imageUrlSchema(policy)` / `safeImageUrl(url, policy)`: the full rule. The
//     service builds the policy from env (IMAGE_URL_HOSTS, NODE_ENV) and applies it on write (reject) and on read
//     (a stored value that fails becomes null). Output DTOs stay permissive (`z.string().url()`) so old rows never
//     break a response; services sanitize before `respond()`.
import { z } from 'zod';

export const IMAGE_URL_MAX_LENGTH = 2048;
/** Default for IMAGE_URL_HOSTS: Google profile photos. The Blob store host joins it with T1104. */
export const DEFAULT_IMAGE_URL_HOSTS: readonly string[] = ['lh3.googleusercontent.com'];

export interface ImageUrlPolicy {
  /** Exact host names allowed over https (no wildcards, no ports). */
  readonly hosts: readonly string[];
  /** Allow http(s)://localhost on any port. Only for NODE_ENV=development. */
  readonly allowLocalhost: boolean;
}

/** Builds the policy a service applies: `hosts` from IMAGE_URL_HOSTS, localhost only in development. */
export function imageUrlPolicy(hosts: readonly string[], nodeEnv: string | undefined): ImageUrlPolicy {
  return { hosts: hosts.map((h) => h.toLowerCase()), allowLocalhost: nodeEnv === 'development' };
}

// Whitespace, control characters and backslashes are refused outright: URL parsers strip or rewrite them, so they
// can hide a scheme or a host.
function hasUnsafeChars(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const c = value.charCodeAt(i);
    if (c <= 0x20 || c === 0x7f || c === 0x5c) return true;
  }
  return /\s/.test(value);
}

function parseUrl(value: string): URL | null {
  if (value.length === 0 || value.length > IMAGE_URL_MAX_LENGTH || hasUnsafeChars(value)) return null;
  try {
    const url = new URL(value);
    return url.username || url.password ? null : url;
  } catch {
    return null;
  }
}

const isLocalhost = (url: URL) => url.hostname === 'localhost' && (url.protocol === 'http:' || url.protocol === 'https:');

/** Shape only (no host list): an https URL, or http(s)://localhost. Used by input contracts. */
export function isImageUrlShape(value: string): boolean {
  const url = parseUrl(value);
  if (!url) return false;
  return isLocalhost(url) || (url.protocol === 'https:' && url.hostname !== '');
}

/** The full rule: https on an allowed host (default port), or localhost when the policy allows it. */
export function isAllowedImageUrl(value: unknown, policy: ImageUrlPolicy): value is string {
  if (typeof value !== 'string') return false;
  const url = parseUrl(value);
  if (!url) return false;
  if (isLocalhost(url)) return policy.allowLocalhost;
  if (url.protocol !== 'https:' || url.port !== '') return false;
  const host = url.hostname.toLowerCase();
  return policy.hosts.some((h) => h.toLowerCase() === host);
}

/** A stored value as it may be shown: unchanged when allowed, otherwise null. */
export function safeImageUrl(value: string | null | undefined, policy: ImageUrlPolicy): string | null {
  return isAllowedImageUrl(value, policy) ? value : null;
}

const IMAGE_URL_SHAPE_MESSAGE = 'must be an https image URL';
const IMAGE_URL_HOST_MESSAGE = 'image host is not allowed';

/** Input contract field: env-free shape check. Services add the host rule with `imageUrlSchema(policy)`. */
export const ImageUrl = z
  .string()
  .trim()
  .max(IMAGE_URL_MAX_LENGTH)
  .refine(isImageUrlShape, { message: IMAGE_URL_SHAPE_MESSAGE });

/** Input field with the full rule, for a service that has its policy. */
export function imageUrlSchema(policy: ImageUrlPolicy) {
  return z
    .string()
    .trim()
    .max(IMAGE_URL_MAX_LENGTH)
    .refine((v) => isAllowedImageUrl(v, policy), { message: IMAGE_URL_HOST_MESSAGE });
}

// ---- image lists (T1701) ----

/** Most extra photos a worker shows next to the main photo. */
export const MAX_GALLERY_PHOTOS = 2;
/** Most photos of the place a restaurant shows (the menu is a single image). */
export const MAX_PLACE_PHOTOS = 2;

/** Output field for a list of images: permissive like the single-image outputs; services sanitize before `respond()`. */
export function imageUrlListOut(max: number) {
  return z.array(z.string().url()).max(max);
}

/** Input field for a list of images: shape only, at most `max`, no repeats. Services add the host rule. */
export function imageUrlListIn(max: number) {
  return z
    .array(ImageUrl)
    .max(max)
    .refine((urls) => new Set(urls).size === urls.length, { message: 'images must not repeat' });
}

/** The allowed images of a stored list, in order (the ones failing the rule are dropped). */
export function safeImageUrls(values: readonly string[] | null | undefined, policy: ImageUrlPolicy): string[] {
  return (values ?? []).filter((v) => isAllowedImageUrl(v, policy));
}
