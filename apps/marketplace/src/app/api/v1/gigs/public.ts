// Shared plumbing for the public gig board (T607): no token, a per-IP fixed-window limit, the feature flag, and
// short public caching. Errors are problem+json like every other route; nothing user-specific is ever returned.
import { verifyServiceToken } from '@mesero/service-auth';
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

/** Header web's server sets to the visitor's IP; trusted only with a valid `web` token carrying gigs:proxy. */
export const CLIENT_IP_HEADER = 'x-mesero-client-ip';

/**
 * The visitor's IP for the per-IP limit. Web renders the board server-side, so its requests arrive from web's own
 * address; web then vouches for the visitor's IP with a short-lived service token. Without a valid token the
 * header is ignored (anyone could send it) and the connection IP is used.
 */
export async function visitorIp(req: Request, trustedKeys: Record<string, string>): Promise<string> {
  const claimed = req.headers.get(CLIENT_IP_HEADER)?.trim();
  const bearer = req.headers.get('authorization')?.match(/^Bearer (.+)$/)?.[1];
  if (claimed && bearer && claimed.length <= 64) {
    try {
      const v = await verifyServiceToken(bearer, { audience: 'marketplace', trustedKeys });
      if (v.callerService === 'web' && v.scopes.includes('gigs:proxy')) return claimed;
    } catch {
      /* fall through to the connection IP */
    }
  }
  return clientIp(req);
}

export async function publicGigs(req: Request, handler: () => Promise<Response>): Promise<Response> {
  try {
    const cfg = env();
    if (!cfg.FEATURE_PUBLIC_GIG_BOARD) throw new MarketplaceError('NOT_FOUND');
    await enforceRateLimit(db(), ipKey('gigs', await visitorIp(req, cfg.SERVICE_PUBLIC_KEYS)), cfg.GIGS_RATE_LIMIT_PER_IP_MINUTE, 60);
    const res = await handler();
    res.headers.set('cache-control', 'public, max-age=30, s-maxage=30');
    return res;
  } catch (e) {
    return toProblem(e);
  }
}
