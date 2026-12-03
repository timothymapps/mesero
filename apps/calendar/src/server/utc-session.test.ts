// Regression: Prisma's pg adapter is only correct when the session zone is UTC (see lib/db.ts).
// The local test cluster's default zone is not UTC, so this fails without the session option.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createCalendarTestDb, CALENDAR_TEST_DB_URL, type CalendarTestDb } from '../test/calendar-test-db';

const run = CALENDAR_TEST_DB_URL ? describe : describe.skip;

run('Prisma sessions run in UTC', () => {
  let t: CalendarTestDb;
  beforeAll(async () => {
    t = await createCalendarTestDb();
  });
  afterAll(async () => {
    await t?.close();
  });

  it('session timezone is UTC', async () => {
    const [row] = await t.prisma.$queryRawUnsafe<{ tz: string }[]>("SELECT current_setting('TimeZone') AS tz");
    expect(row?.tz).toBe('UTC');
  });

  it('a value written by SQL reads back unchanged, and a value written by Prisma is stored unchanged', async () => {
    const a = randomUUID();
    await t.query(
      `SET timezone = 'America/La_Paz';
       INSERT INTO occupancy_block (id, user_id, start_at, end_at, kind)
       VALUES ('${a}', 'u', '2027-01-11T02:00:00Z', '2027-01-11T06:00:00Z', 'IMPORTED_BUSY')`,
    );
    const read = await t.prisma.occupancyBlock.findUniqueOrThrow({ where: { id: a } });
    expect(read.startAt.toISOString()).toBe('2027-01-11T02:00:00.000Z');

    const b = randomUUID();
    await t.prisma.occupancyBlock.create({
      data: { id: b, userId: 'u', kind: 'IMPORTED_BUSY', startAt: new Date('2027-02-01T03:00:00Z'), endAt: new Date('2027-02-01T05:00:00Z') },
    });
    const res = await t.query(
      `SELECT to_char(start_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI') AS s FROM occupancy_block WHERE id = $1`,
      [b],
    );
    expect((res.rows[0] as { s: string }).s).toBe('2027-02-01T03:00');
  });
});
