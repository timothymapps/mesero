// ICS import service on real Postgres: replacement, atomicity, privacy of stored rows, delete, per-user isolation.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createCalendarTestDb, CALENDAR_TEST_DB_URL, type CalendarTestDb } from '../../test/calendar-test-db';
import { CalendarError } from '../errors';
import type { ImportDeps } from './deps';
import { deleteImport, importIcs } from './import';

const fixture = (name: string) => new Uint8Array(readFileSync(fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url))));

const NOW = new Date('2027-03-01T12:00:00Z');
const cfg = { ICS_MAX_BYTES: 1_048_576, ICS_MAX_OCCURRENCES: 5000, ICS_WINDOW_PAST_DAYS: 7, ICS_WINDOW_FUTURE_DAYS: 90 };
const U = '00000000-0000-4000-8000-0000000000e1';
const OTHER = '00000000-0000-4000-8000-0000000000e2';

const run = CALENDAR_TEST_DB_URL ? describe : describe.skip;

run('ICS import service (real Postgres)', () => {
  let t: CalendarTestDb;
  let deps: ImportDeps;

  beforeAll(async () => {
    t = await createCalendarTestDb();
    deps = { prisma: t.prisma, now: () => NOW, cfg };
  });

  afterAll(async () => {
    await t?.close();
  });

  beforeEach(async () => {
    await t.query('DELETE FROM occupancy_block; DELETE FROM imported_calendar');
  });

  const imported = (userId = U) => t.prisma.importedCalendar.findUnique({ where: { userId } });
  const blocks = (userId = U) =>
    t.prisma.occupancyBlock.findMany({ where: { userId, kind: 'IMPORTED_BUSY' }, orderBy: { startAt: 'asc' } });

  it('stores only start/end as IMPORTED_BUSY blocks and records the import', async () => {
    const res = await importIcs(deps, U, fixture('google.ics'));
    expect(res).toEqual({
      blockCount: 3,
      rangeStart: '2027-03-02T15:00:00.000Z',
      rangeEnd: '2027-03-16T18:45:00.000Z',
    });
    const rows = await blocks();
    expect(rows.map((r) => [r.startAt.toISOString(), r.endAt.toISOString()])).toEqual([
      ['2027-03-02T15:00:00.000Z', '2027-03-02T17:30:00.000Z'],
      ['2027-03-15T13:00:00.000Z', '2027-03-15T14:00:00.000Z'],
      ['2027-03-16T18:00:00.000Z', '2027-03-16T18:45:00.000Z'],
    ]);
    for (const r of rows) {
      expect(r.restaurantId).toBeNull();
      expect(r.sourceId).toBe((await imported())?.id);
    }
    const rec = await imported();
    expect(rec?.blockCount).toBe(3);
    expect(rec?.fileHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('a second import replaces the first completely', async () => {
    await importIcs(deps, U, fixture('google.ics'));
    const res = await importIcs(deps, U, fixture('apple.ics'));
    expect(res.blockCount).toBe(2);
    const rows = await blocks();
    expect(rows.map((r) => r.startAt.toISOString())).toEqual(['2027-03-04T12:30:00.000Z', '2027-03-05T12:00:00.000Z']);
  });

  it('a failing import leaves the previous import intact', async () => {
    const before = await importIcs(deps, U, fixture('google.ics'));
    const beforeRec = await imported();
    await expect(importIcs(deps, U, fixture('bomb.ics'))).rejects.toBeInstanceOf(CalendarError);
    expect(await blocks()).toHaveLength(before.blockCount);
    expect((await imported())?.fileHash).toBe(beforeRec?.fileHash);
  });

  it('an empty result stores no blocks and uses the window bounds as the range', async () => {
    const res = await importIcs(deps, U, fixture('cancelled.ics'));
    expect(res).toEqual({ blockCount: 0, rangeStart: null, rangeEnd: null });
    expect(await blocks()).toHaveLength(0);
    const rec = await imported();
    expect(rec?.blockCount).toBe(0);
    expect(rec?.rangeStart.toISOString()).toBe('2027-02-22T12:00:00.000Z');
    expect(rec?.rangeEnd.toISOString()).toBe('2027-05-30T12:00:00.000Z');
  });

  it('no stored text: SUMMARY, DESCRIPTION, LOCATION, ATTENDEE and URLs never reach the database', async () => {
    await importIcs(deps, U, fixture('secret.ics'));
    const stored = JSON.stringify({
      blocks: await t.prisma.occupancyBlock.findMany(),
      imports: await t.prisma.importedCalendar.findMany(),
    });
    expect(stored).not.toContain('Cita');
    expect(stored).not.toContain('example.test');
    expect(stored).not.toContain('Juan');
    expect(stored).toContain('2027-03-05');
  });

  it('delete removes the user\'s imported blocks and import record, and is idempotent', async () => {
    await importIcs(deps, U, fixture('google.ics'));
    await deleteImport(deps, U);
    expect(await blocks()).toHaveLength(0);
    expect(await imported()).toBeNull();
    await expect(deleteImport(deps, U)).resolves.toBeUndefined();
  });

  it("another user's blocks and shifts are untouched by import and delete", async () => {
    await t.prisma.occupancyBlock.create({
      data: { userId: OTHER, kind: 'IMPORTED_BUSY', startAt: new Date('2027-03-02T10:00:00Z'), endAt: new Date('2027-03-02T11:00:00Z') },
    });
    await t.prisma.occupancyBlock.create({
      data: { userId: U, kind: 'SHIFT', restaurantId: '00000000-0000-4000-8000-0000000000a1', sourceId: 'shift-1', startAt: new Date('2030-01-01T10:00:00Z'), endAt: new Date('2030-01-01T18:00:00Z') },
    });
    await importIcs(deps, U, fixture('google.ics'));
    await deleteImport(deps, U);
    expect(await t.prisma.occupancyBlock.count({ where: { userId: OTHER, kind: 'IMPORTED_BUSY' } })).toBe(1);
    expect(await t.prisma.occupancyBlock.count({ where: { userId: U, kind: 'SHIFT' } })).toBe(1);
    expect(await imported(OTHER)).toBeNull();
  });
});
