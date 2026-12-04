// Fixed-window rate limiting in Postgres (docs/marketplace-search.md "Rate limits"). Stateless app instances share
// the counters, so the limit holds across Vercel functions. One UPSERT per request; no read-then-write race.
import { createHash } from 'node:crypto';
import type { PrismaClient } from '../generated/prisma/client';
import { MarketplaceError } from '../server/errors';
import { schemaOf } from './db';

export interface RateLimitResult {
  allowed: boolean;
  /** Requests counted in the current window, including this one. */
  count: number;
  /** Seconds until the window resets (for Retry-After). */
  retryAfterSeconds: number;
}

/**
 * Counts one request for `key` in the current window of `windowSeconds` and says whether it is within `limit`.
 * On roughly 1% of calls, the finished windows of the same scope (the key's prefix before the first ':') are purged.
 * Each scope uses one window size, so a purge never touches a window that is still counting (a blanket "older than
 * an hour" purge used to reset the daily reports limit).
 */
export async function hitRateLimit(
  prisma: PrismaClient,
  key: string,
  limit: number,
  windowSeconds: number,
  now: Date = new Date(),
  random: () => number = Math.random,
): Promise<RateLimitResult> {
  const windowMs = windowSeconds * 1000;
  const windowStart = new Date(Math.floor(now.getTime() / windowMs) * windowMs);
  const table = `"${schemaOf(prisma)}"."rate_limit_bucket"`;
  const rows = await prisma.$queryRawUnsafe<{ count: number }[]>(
    `INSERT INTO ${table} (key, window_start, count) VALUES ($1, $2, 1)
     ON CONFLICT (key, window_start) DO UPDATE SET count = ${table}.count + 1
     RETURNING count`,
    key,
    windowStart,
  );
  if (random() < 0.01) {
    await prisma.$executeRawUnsafe(
      `DELETE FROM ${table} WHERE split_part(key, ':', 1) = $1 AND window_start < $2`,
      key.split(':')[0],
      windowStart,
    );
  }
  const count = Number(rows[0]?.count ?? 0);
  return {
    allowed: count <= limit,
    count,
    retryAfterSeconds: Math.max(1, Math.ceil((windowStart.getTime() + windowMs - now.getTime()) / 1000)),
  };
}

/** Throws 429 RATE_LIMITED (via MarketplaceError) when the key is over its limit. */
export async function enforceRateLimit(
  prisma: PrismaClient,
  key: string,
  limit: number,
  windowSeconds: number,
  now?: Date,
): Promise<void> {
  const r = await hitRateLimit(prisma, key, limit, windowSeconds, now);
  if (!r.allowed) throw new MarketplaceError('RATE_LIMITED', 'RATE_LIMITED', undefined, r.retryAfterSeconds);
}

/**
 * Key for an anonymous caller. The raw IP is never stored: it is hashed together with the window's date, so a key
 * cannot be linked across days. (IPv4 hashes are brute-forceable; rows are purged soon after their window ends.)
 */
export function ipKey(scope: string, ip: string, now: Date = new Date()): string {
  const day = now.toISOString().slice(0, 10);
  return `${scope}:ip:${createHash('sha256').update(`${day}|${ip}`).digest('hex').slice(0, 32)}`;
}

/** Key for an authenticated caller acting for a restaurant. */
export function userKey(scope: string, userId: string, restaurantId?: string): string {
  return restaurantId ? `${scope}:u:${userId}:r:${restaurantId}` : `${scope}:u:${userId}`;
}
