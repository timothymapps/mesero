// Per-request dependencies for postings (T607). Without WORKFORCE_URL and a signing key Marketplace cannot create
// or cancel the shift behind a posting, so those calls answer 503 UNAVAILABLE instead of pretending.
import type { PostingDeps } from '../domain/postings/postings';
import { MarketplaceError } from '../server/errors';
import { db } from './db';
import { env } from './env';
import { HttpWorkforce, type WorkforceGateway } from './workforce-http';

const notConfigured: WorkforceGateway = {
  createGigShift: () => Promise.reject(new MarketplaceError('UNAVAILABLE')),
  cancelShift: () => Promise.reject(new MarketplaceError('UNAVAILABLE')),
};

export function postingDeps(): PostingDeps {
  const cfg = env();
  return {
    prisma: db(),
    minHourlyRateCents: cfg.MIN_HOURLY_RATE_CENTS,
    now: () => new Date(),
    workforce: ({ userId, tenantId }) =>
      cfg.WORKFORCE_URL && cfg.SERVICE_JWT_PRIVATE_KEY
        ? new HttpWorkforce({ baseUrl: cfg.WORKFORCE_URL, privateKeyPem: cfg.SERVICE_JWT_PRIVATE_KEY, actorUserId: userId, tenantId })
        : notConfigured,
  };
}
