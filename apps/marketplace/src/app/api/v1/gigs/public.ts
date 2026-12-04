// Shared plumbing for the public gig board (T607): no token, a per-IP fixed-window limit, the feature flag, and
// short public caching. Errors are problem+json like every other route; nothing user-specific is ever returned.
import { db } from '../../../../lib/db';
import { env } from '../../../../lib/env';
import { toProblem } from '../../../../lib/http';
import { enforceRateLimit, ipKey } from '../../../../lib/rate-limit';
import { MarketplaceError } from '../../../../server/errors';

/** The caller's IP as Vercel reports it (first hop of x-forwarded-for), or a shared bucket when absent. */
export function clientIp(req: Request): string {
  const real = req.headers.get('x-real-ip')?.trim();
  if (real) return real;
  const fwd = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  return fwd || 'unknown';
}

export async function publicGigs(req: Request, handler: () => Promise<Response>): Promise<Response> {
  try {
    const cfg = env();
    if (!cfg.FEATURE_PUBLIC_GIG_BOARD) throw new MarketplaceError('NOT_FOUND');
    await enforceRateLimit(db(), ipKey('gigs', clientIp(req)), cfg.GIGS_RATE_LIMIT_PER_IP_MINUTE, 60);
    const res = await handler();
    res.headers.set('cache-control', 'public, max-age=30, s-maxage=30');
    return res;
  } catch (e) {
    return toProblem(e);
  }
}
