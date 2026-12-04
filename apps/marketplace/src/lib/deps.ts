// Per-request dependencies for postings (T607). Without WORKFORCE_URL and a signing key Marketplace cannot create
// or cancel the shift behind a posting, so those calls answer 503 UNAVAILABLE instead of pretending.
import type { OfferDeps } from '../domain/offers/offers';
import type { PostingDeps } from '../domain/postings/postings';
import { CalendarUnavailableError, HttpCalendar, type OccupancyChecker } from './calendar-http';
import { payoutsNotRequiredYet } from './payouts';
import { MarketplaceError } from '../server/errors';
import { db } from './db';
import { env } from './env';
import { HttpWorkforce, type WorkforceGateway } from './workforce-http';

const notConfigured: WorkforceGateway = {
  createGigShift: () => Promise.reject(new MarketplaceError('UNAVAILABLE')),
  cancelShift: () => Promise.reject(new MarketplaceError('UNAVAILABLE')),
  bookShift: () => Promise.reject(new MarketplaceError('UNAVAILABLE')),
};

function workforceFor(cfg: ReturnType<typeof env>) {
  return ({ userId, tenantId }: { userId: string; tenantId: string }): WorkforceGateway =>
    cfg.WORKFORCE_URL && cfg.SERVICE_JWT_PRIVATE_KEY
      ? new HttpWorkforce({ baseUrl: cfg.WORKFORCE_URL, privateKeyPem: cfg.SERVICE_JWT_PRIVATE_KEY, actorUserId: userId, tenantId })
      : notConfigured;
}

export function offerDeps(): OfferDeps {
  const cfg = env();
  return {
    prisma: db(),
    workforce: workforceFor(cfg),
    payouts: payoutsNotRequiredYet,
    offerTtlHours: cfg.OFFER_TTL_HOURS,
    now: () => new Date(),
  };
}

export function postingDeps(): PostingDeps {
  const cfg = env();
  return {
    prisma: db(),
    minHourlyRateCents: cfg.MIN_HOURLY_RATE_CENTS,
    now: () => new Date(),
    workforce: workforceFor(cfg),
  };
}

/**
 * Free/busy checker for recommendations (T606). Without CALENDAR_URL + signing key it fails every call
 * (CalendarUnavailableError): recommendations must not claim someone is free when nobody checked.
 */
export function occupancyChecker(actorUserId: string): OccupancyChecker {
  const cfg = env();
  if (cfg.CALENDAR_URL && cfg.SERVICE_JWT_PRIVATE_KEY) {
    return new HttpCalendar({ baseUrl: cfg.CALENDAR_URL, privateKeyPem: cfg.SERVICE_JWT_PRIVATE_KEY, actorUserId });
  }
  return { freeMany: () => Promise.reject(new CalendarUnavailableError()) };
}
