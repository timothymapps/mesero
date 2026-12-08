// The in-app notifications list's shared bits (T1822). Pure: safe on the client and in tests.

/** Window event fired once the list marked everything seen; the sidebar drops its unread dot on it. */
export const INBOX_SEEN_EVENT = 'mesero:inbox-seen';

/**
 * A notification's link, only when it is a same-origin path (`/me/shifts`, `/offers/x?y=1`). Absolute and
 * protocol-relative URLs, backslashes and control characters give null: the entry then renders without a link.
 */
export function inboxHref(url: string | null): string | null {
  if (!url || !url.startsWith('/') || url.startsWith('//')) return null;
  if (url.includes('\\') || url.includes('://')) return null;
  for (let i = 0; i < url.length; i++) {
    const code = url.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) return null;
  }
  return url;
}
