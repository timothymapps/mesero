import { db } from '../../lib/db';
import { env } from '../../lib/env';

/** Dependencies of the ICS feed for route handlers. Tests replace this module with vi.mock. */
export function feedDeps() {
  return {
    prisma: db(),
    now: () => new Date(),
    pepper: env().FEED_TOKEN_PEPPER,
    appUrl: env().APP_URL,
  };
}

export type FeedDeps = ReturnType<typeof feedDeps>;
