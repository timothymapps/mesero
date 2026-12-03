// Request-side entry point for service clients (T500). Server-only: holds Core's signing key.
// Marketplace and Payments clients are added with those services (M6, M8).
import 'server-only';
import { env } from '../../lib/env';
import { calendarClient } from './calendar';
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
