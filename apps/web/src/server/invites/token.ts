// Invite tokens (T206 creates, T207 accepts). Only the SHA-256 is stored; the raw token is shown once in the link.
import { createHash, randomBytes } from 'node:crypto';

export const INVITE_TTL_DAYS = 7;

export function hashInviteToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

/** 32 random bytes, base64url (43 chars). */
export function newInviteToken(): { token: string; tokenHash: string } {
  const token = randomBytes(32).toString('base64url');
  return { token, tokenHash: hashInviteToken(token) };
}

/** Accepts only the exact format newInviteToken produces, so junk never reaches the DB lookup. */
export function isWellFormedInviteToken(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{43}$/.test(value);
}

export function invitePath(token: string): string {
  return `/join/${token}`;
}
