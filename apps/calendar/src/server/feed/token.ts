import { createHmac, randomBytes } from 'node:crypto';

/** A feed token is 32 random bytes, base64url-encoded (43 characters). */
export const FEED_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export function generateFeedToken(): string {
  return randomBytes(32).toString('base64url');
}

/**
 * HMAC-SHA256 of the token keyed by the server pepper, hex. Only this digest is stored; the raw token is
 * returned once to its owner and never persisted or logged.
 */
export function hashFeedToken(token: string, pepper: string | undefined): string {
  if (!pepper) throw new Error('FEED_TOKEN_PEPPER is not configured');
  return createHmac('sha256', pepper).update(token).digest('hex');
}
