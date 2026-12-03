// ICS import (T402): parse a user's calendar file into IMPORTED_BUSY occupancy blocks, replacing the previous import.
// Only start/end instants are stored. Nothing in the file is fetched or persisted beyond those times.
import { createHash } from 'node:crypto';
import type { ImportResultDto } from '@mesero/contracts';
import { calendarTx } from '../../lib/tx';
import type { ImportDeps } from './deps';
import { parseBusy } from './parse';

const DAY_MS = 86_400_000;

/** Parses and stores the user's busy times; the previous import is replaced in one transaction. */
export async function importIcs(deps: ImportDeps, userId: string, bytes: Uint8Array): Promise<ImportResultDto> {
  const now = deps.now();
  const text = new TextDecoder('utf-8').decode(bytes);
  const busy = parseBusy(text, {
    now,
    pastDays: deps.cfg.ICS_WINDOW_PAST_DAYS,
    futureDays: deps.cfg.ICS_WINDOW_FUTURE_DAYS,
    maxOccurrences: deps.cfg.ICS_MAX_OCCURRENCES,
  });
  const fileHash = createHash('sha256').update(bytes).digest('hex');
  const windowStart = new Date(now.getTime() - deps.cfg.ICS_WINDOW_PAST_DAYS * DAY_MS);
  const windowEnd = new Date(now.getTime() + deps.cfg.ICS_WINDOW_FUTURE_DAYS * DAY_MS);
  // `busy` is sorted by start, so the first block gives the earliest start.
  const first = busy[0];
  const rangeStart = first ? first.start : windowStart;
  const rangeEnd = first ? busy.reduce((m, b) => (b.end > m ? b.end : m), first.end) : windowEnd;

  await calendarTx(deps.prisma, async (tx) => {
    await lockUser(tx, userId);
    await tx.occupancyBlock.deleteMany({ where: { userId, kind: 'IMPORTED_BUSY' } });
    const imported = await tx.importedCalendar.upsert({
      where: { userId },
      create: { userId, fileHash, rangeStart, rangeEnd, blockCount: busy.length },
      update: { fileHash, rangeStart, rangeEnd, blockCount: busy.length, importedAt: now },
    });
    if (busy.length) {
      await tx.occupancyBlock.createMany({
        data: busy.map((b) => ({
          userId,
          startAt: b.start,
          endAt: b.end,
          kind: 'IMPORTED_BUSY' as const,
          restaurantId: null,
          sourceId: imported.id,
        })),
      });
    }
  });

  return {
    blockCount: busy.length,
    rangeStart: busy.length ? rangeStart.toISOString() : null,
    rangeEnd: busy.length ? rangeEnd.toISOString() : null,
  };
}

/** Removes the user's imported busy times and import record. Idempotent. */
export async function deleteImport(deps: ImportDeps, userId: string): Promise<void> {
  await calendarTx(deps.prisma, async (tx) => {
    await lockUser(tx, userId);
    await tx.occupancyBlock.deleteMany({ where: { userId, kind: 'IMPORTED_BUSY' } });
    await tx.importedCalendar.deleteMany({ where: { userId } });
  });
}

/** Same per-user advisory lock as reservations (`calendar.user:<userId>`). */
async function lockUser(tx: Parameters<Parameters<typeof calendarTx>[1]>[0], userId: string): Promise<void> {
  await tx.$executeRawUnsafe(`SELECT pg_advisory_xact_lock(hashtext('calendar.user:' || $1))`, userId);
}
