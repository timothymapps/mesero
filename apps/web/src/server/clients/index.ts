// Request-side entry point for service clients (T500). Server-only: holds Core's signing key.
import 'server-only';
import { env } from '../../lib/env';
import { calendarClient } from './calendar';
import { marketplaceClient } from './marketplace';
import { notificationsClient } from './notifications';
import { paymentsClient } from './payments';
import { workforceClient } from './workforce';

export { restaurantContext, restaurantScopes, workerContext } from './actor';
export { ServiceError, ServiceUnavailableError, type CallContext } from './http';

export function workforce() {
  const cfg = env();
  return workforceClient({ baseUrl: cfg.WORKFORCE_URL, privateKeyPem: cfg.SERVICE_JWT_PRIVATE_KEY });
}

export function calendar() {
  const cfg = env();
  return calendarClient({ baseUrl: cfg.CALENDAR_URL, privateKeyPem: cfg.SERVICE_JWT_PRIVATE_KEY });
}

export function marketplace() {
  const cfg = env();
  return marketplaceClient({ baseUrl: cfg.MARKETPLACE_URL, privateKeyPem: cfg.SERVICE_JWT_PRIVATE_KEY });
}

export function notifications() {
  const cfg = env();
  return notificationsClient({ baseUrl: cfg.NOTIFICATIONS_URL, privateKeyPem: cfg.SERVICE_JWT_PRIVATE_KEY });
}

export function payments() {
  const cfg = env();
  return paymentsClient({ baseUrl: cfg.PAYMENTS_URL, privateKeyPem: cfg.SERVICE_JWT_PRIVATE_KEY });
}
