import { db } from '../../lib/db';
import { env } from '../../lib/env';
import type { OccupancyDeps } from './service';

/** Dependencies of the occupancy service for route handlers. Tests replace this module with vi.mock. */
export function occupancyDeps(): OccupancyDeps {
  return { prisma: db(), now: () => new Date(), defaultTtlSeconds: env().RESERVATION_TTL_SECONDS };
}
