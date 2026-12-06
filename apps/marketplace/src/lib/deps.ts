// Per-request dependencies for postings (T607). Without WORKFORCE_URL and a signing key Marketplace cannot create
// or cancel the shift behind a posting, so those calls answer 503 UNAVAILABLE instead of pretending.
import type { OfferDeps } from '../domain/offers/offers';
import type { PostingDeps } from '../domain/postings/postings';
import { CalendarUnavailableError, HttpCalendar, type OccupancyChecker } from './calendar-http';
import { HttpPayouts, payoutsNotRequiredYet, payoutsUnavailable, type PayoutsGate } from './payouts';
import { MarketplaceError } from '../server/errors';
import { db } from './db';
import { env } from './env';
import { imagePolicy } from './images';
import { HttpWorkforce, type WorkforceGateway } from './workforce-http';

const notConfigured: WorkforceGateway = {
  createGigShift: () => Promise.reject(new MarketplaceError('UNAVAILABLE')),
  cancelShift: () => Promise.reject(new MarketplaceError('UNAVAILABLE')),
  bookShift: () => Promise.reject(new MarketplaceError('UNAVAILABLE')),
  postShiftAsGig: () => Promise.reject(new MarketplaceError('UNAVAILABLE')),
  unpostGigShift: () => Promise.reject(new MarketplaceError('UNAVAILABLE')),
};

function workforceFor(cfg: ReturnType<typeof env>) {
  return ({ userId, tenantId }: { userId: string; tenantId: string }): WorkforceGateway =>
    cfg.WORKFORCE_URL && cfg.SERVICE_JWT_PRIVATE_KEY
      ? new HttpWorkforce({ baseUrl: cfg.WORKFORCE_URL, privateKeyPem: cfg.SERVICE_JWT_PRIVATE_KEY, actorUserId: userId, tenantId })
      : notConfigured;
}

/** Payments decides who can be paid. Without it: local dev lets everyone through, production lets nobody through. */
function payoutsFor(cfg: ReturnType<typeof env>): PayoutsGate {
  if (cfg.PAYMENTS_URL && cfg.SERVICE_JWT_PRIVATE_KEY) return new HttpPayouts({ baseUrl: cfg.PAYMENTS_URL, privateKeyPem: cfg.SERVICE_JWT_PRIVATE_KEY });
  return cfg.NODE_ENV === 'production' ? payoutsUnavailable : payoutsNotRequiredYet;
}

export function offerDeps(): OfferDeps {
  const cfg = env();
  return {
    prisma: db(),
    workforce: workforceFor(cfg),
    payouts: payoutsFor(cfg),
    occupancy: occupancyChecker,
    offerTtlHours: cfg.OFFER_TTL_HOURS,
    now: () => new Date(),
    images: imagePolicy(),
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
