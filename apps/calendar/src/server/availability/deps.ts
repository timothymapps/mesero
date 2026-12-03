import type { PrismaClient } from '../../generated/prisma/client';
import { db } from '../../lib/db';

/** Collaborators of the availability and hours routes; tests replace this module. */
export interface AvailabilityDeps {
  prisma: PrismaClient;
  now: () => Date;
}

export function availabilityDeps(): AvailabilityDeps {
  return { prisma: db(), now: () => new Date() };
}
