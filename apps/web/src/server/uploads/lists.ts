// Image lists (T1701): the worker gallery (up to 2), the photos of the place (up to 2) and the menu (1). Pure helpers
// that compute the next list; callers save it and retire the uploads that dropped out. The limits are enforced here,
// on the server, whatever the client shows.

export type ListChange = { ok: true; urls: string[] } | { ok: false; code: 'LIMIT_REACHED' | 'NOT_FOUND' | 'INVALID_INPUT' };

/**
 * Adds `url` at the end, or in place of `replace` when given (same position). Refused with LIMIT_REACHED when the
 * list is full and nothing is replaced, NOT_FOUND when `replace` is not in the list.
 */
export function addToList(current: readonly string[], url: string, max: number, replace?: string | null): ListChange {
  if (replace) {
    const at = current.indexOf(replace);
    if (at < 0) return { ok: false, code: 'NOT_FOUND' };
    const urls = [...current];
    urls[at] = url;
    return { ok: true, urls };
  }
  if (current.length >= max) return { ok: false, code: 'LIMIT_REACHED' };
  return { ok: true, urls: [...current, url] };
}

/** Removes `url`. NOT_FOUND when it is not in the list. */
export function removeFromList(current: readonly string[], url: string): ListChange {
  if (!current.includes(url)) return { ok: false, code: 'NOT_FOUND' };
  return { ok: true, urls: current.filter((u) => u !== url) };
}

/** The same images in a new order: `order` must hold exactly the current images (INVALID_INPUT otherwise). */
export function reorderList(current: readonly string[], order: readonly string[]): ListChange {
  const same = order.length === current.length && new Set(order).size === order.length && order.every((u) => current.includes(u));
  return same ? { ok: true, urls: [...order] } : { ok: false, code: 'INVALID_INPUT' };
}

/** A client-supplied URL list: strings only, at most `max`. Anything else is null. */
export function parseUrlList(value: unknown, max: number): string[] | null {
  if (!Array.isArray(value) || value.length > max) return null;
  return value.every((v) => typeof v === 'string' && v.length > 0 && v.length <= 2048) ? (value as string[]) : null;
}

/** A client-supplied URL: a non-empty string of at most 2048 characters, else null. */
export function parseUrl(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 && value.length <= 2048 ? value : null;
}
