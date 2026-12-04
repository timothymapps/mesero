// Reports (T611). Anyone with profile:write can report a worker or a restaurant. Exactly one target per report. Reports
// are write-only: nothing in the API reads them back. At most REPORTS_PER_DAY reports per reporter per day.
import { CreateReportBody, type ReportDto as ReportDtoT } from '@mesero/contracts';
import type { PrismaClient } from '../../generated/prisma/client';
import { enforceRateLimit, userKey } from '../../lib/rate-limit';
import { MarketplaceError, parseInput } from '../../server/errors';
import type { OfferActor } from '../offers/offers';

export interface ReportDeps {
  prisma: PrismaClient;
  now: () => Date;
}

export const REPORTS_PER_DAY = 5;
const DAY_SECONDS = 86_400;

/** POST /reports → 201 { id, createdAt }. Validation, then self-reports (422), then the daily limit (429). */
export async function createReport(deps: ReportDeps, actor: OfferActor, input: unknown): Promise<ReportDtoT> {
  const body = parseInput(CreateReportBody, input);
  const hasUser = body.subjectUserId !== undefined;
  const hasRestaurant = body.restaurantId !== undefined;
  if (hasUser === hasRestaurant) {
    throw new MarketplaceError('VALIDATION', 'give exactly one of subjectUserId or restaurantId', {
      subjectUserId: 'give exactly one of subjectUserId or restaurantId',
    });
  }
  if (hasUser && body.subjectUserId === actor.userId) throw new MarketplaceError('UNPROCESSABLE', 'cannot report yourself');
  if (hasRestaurant && actor.tenantId === body.restaurantId) {
    throw new MarketplaceError('UNPROCESSABLE', 'cannot report your own restaurant');
  }

  // Fixed 24-hour window on this reporter's counter; the key holds no date, so the window is not stretched by a key change.
  await enforceRateLimit(deps.prisma, userKey('reports', actor.userId), REPORTS_PER_DAY, DAY_SECONDS, deps.now());

  const row = await deps.prisma.report.create({
    data: {
      reporterId: actor.userId,
      targetUserId: body.subjectUserId ?? null,
      targetRestaurantId: body.restaurantId ?? null,
      reason: body.reason.trim(),
      createdAt: deps.now(),
    },
  });
  return { id: row.id, createdAt: row.createdAt.toISOString() };
}
