const JOIN_LINK = /\/join\/([^/?#\s]+)/;
const RAW_TOKEN = /^[A-Za-z0-9_-]{8,256}$/;

/**
 * Accepts either a raw invite token or a pasted link containing `/join/<token>`.
 * Purely client-side: nothing is looked up on the server before the user submits.
 */
export function extractInviteToken(input: string): string | null {
  const value = input.trim();
  const fromLink = JOIN_LINK.exec(value);
  if (fromLink?.[1]) return fromLink[1];
  return RAW_TOKEN.test(value) ? value : null;
}
