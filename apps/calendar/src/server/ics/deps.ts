import { db } from '../../lib/db';
import { env } from '../../lib/env';
import type { PrismaClient } from '../../generated/prisma/client';

/** The ICS settings the import service needs (validated by @mesero/env). */
export interface IcsConfig {
  ICS_MAX_BYTES: number;
  ICS_MAX_OCCURRENCES: number;
  ICS_WINDOW_PAST_DAYS: number;
  ICS_WINDOW_FUTURE_DAYS: number;
}

export interface ImportDeps {
  prisma: PrismaClient;
  now: () => Date;
  cfg: IcsConfig;
}

/** Production dependencies; evaluated per request so importing this module needs no configuration. */
export function importDeps(): ImportDeps {
  return { prisma: db(), now: () => new Date(), cfg: env() };
}
