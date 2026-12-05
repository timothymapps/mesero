// Request-bound entry point for the sidebar (T1206). Navigation only: pages keep their own authorization.
import 'server-only';
import { cache } from 'react';
import { createLogger } from '@mesero/observability';
import { db } from '../../lib/db';
import { env } from '../../lib/env';
import { resolveNav } from './links';

export { resolveNav, labelFor, isInternalHref, NAV_FLAGS, type NavFlags } from './links';

const log = createLogger({ service: 'web' });

/** The signed-in user's sidebar groups, memoized per request with React `cache`. */
export const navFor = cache((userId: string, currentRestaurantId?: string | null) =>
  resolveNav(db(), userId, {
    flags: { SUBSCRIPTION_REQUIRED: env().SUBSCRIPTION_REQUIRED },
    currentRestaurantId: currentRestaurantId ?? null,
    log: (message) => log.warn({ event: 'nav.link_skipped', message }),
  }),
);
