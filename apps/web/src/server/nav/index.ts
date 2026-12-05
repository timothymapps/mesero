// Request-bound entry point for the sidebar (T1206). Navigation only: pages keep their own authorization.
import 'server-only';
import { cache } from 'react';
import { createLogger } from '@mesero/observability';
import { db } from '../../lib/db';
import { env } from '../../lib/env';
import { audiencesFor, resolveNav } from './links';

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

/**
 * Whether `userId` is a gig worker, by the same audience rule navFor uses (T1206/T1304). Used to hide the worker
 * sub-tabs on /me for owners who have no worker profile. Navigation only: it grants nothing.
 */
export const isWorkerFor = cache(async (userId: string) => (await audiencesFor(db(), userId)).audiences.includes('WORKER'));
