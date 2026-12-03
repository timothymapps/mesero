// Weekly scheduled minutes for one person (GET /hours/me). Counts SHIFT blocks across all restaurants,
// clipped to the week. RESERVED and IMPORTED_BUSY blocks are not scheduled time and are ignored.
import type { PrismaClient } from '../../generated/prisma/client';
import { DEFAULT_TIME_ZONE, MS_PER_MINUTE, mondayWeekBounds } from './zone';

export { mondayWeekBounds };

/** Minutes of SHIFT blocks for `userId` inside [from, to), rounded once at the end. */
export async function scheduledMinutesInRange(
  prisma: Pick<PrismaClient, 'occupancyBlock'>,
  userId: string,
  range: { from: Date; to: Date },
): Promise<number> {
  const shifts = await prisma.occupancyBlock.findMany({
    where: { userId, kind: 'SHIFT', startAt: { lt: range.to }, endAt: { gt: range.from } },
    select: { startAt: true, endAt: true },
  });
  let ms = 0;
  for (const s of shifts) {
    const start = Math.max(s.startAt.getTime(), range.from.getTime());
    const end = Math.min(s.endAt.getTime(), range.to.getTime());
    if (end > start) ms += end - start;
  }
  return Math.round(ms / MS_PER_MINUTE);
}

/** `/hours/me`: the user's scheduled minutes in the Puerto Rico week starting at `weekStart` (a Monday). */
export async function weeklyHours(
  prisma: Pick<PrismaClient, 'occupancyBlock'>,
  userId: string,
  weekStart: string | undefined,
): Promise<{ weekStart: string; scheduledMinutes: number }> {
  const bounds = mondayWeekBounds(weekStart, DEFAULT_TIME_ZONE);
  const scheduledMinutes = await scheduledMinutesInRange(prisma, userId, bounds);
  return { weekStart: bounds.weekStart, scheduledMinutes };
}
