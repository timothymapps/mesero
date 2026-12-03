/** Fallback destination when `next` is missing or unsafe. */
const DEFAULT_NEXT = '/';

/**
 * Returns `value` only when it is a same-origin relative path such as `/me` or `/me?x=1`.
 * Anything else (arrays, absolute URLs, protocol-relative `//host`, `/\host` which browsers
 * treat as `//host`, control characters, `javascript:` URLs) falls back to `/`.
 */
export function safeNext(value: unknown): string {
  if (typeof value !== 'string') return DEFAULT_NEXT;
  if (!value.startsWith('/')) return DEFAULT_NEXT;
  if (value.startsWith('//') || value.startsWith('/\\')) return DEFAULT_NEXT;
  // Backslashes and control characters (tabs/newlines are stripped by browsers) can smuggle a host.
  if (value.includes('\\') || hasControlCharacter(value)) return DEFAULT_NEXT;
  return value;
}

function hasControlCharacter(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) return true;
  }
  return false;
}
