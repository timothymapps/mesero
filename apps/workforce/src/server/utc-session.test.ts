// Regression: Prisma's pg adapter is only correct when the session zone is UTC (see lib/db.ts).
// The local test cluster's default zone is not UTC, so this fails without the session option.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createWorkforceTestDb, WORKFORCE_TEST_DB_URL, type WorkforceTestDb } from '../test/workforce-test-db';

const run = WORKFORCE_TEST_DB_URL ? describe : describe.skip;

run('Prisma sessions run in UTC', () => {
  let t: WorkforceTestDb;
  const pos = randomUUID();
  beforeAll(async () => {
    t = await createWorkforceTestDb();
    await t.query(`INSERT INTO position (id, restaurant_id, code, label) VALUES ($1, 'r-utc', 'SERVER', 'x')`, [pos]);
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
       INSERT INTO shift (id, restaurant_id, position_id, start_at, end_at, created_by, updated_at)
       VALUES ('${a}', 'r-utc', '${pos}', '2027-01-11T02:00:00Z', '2027-01-11T06:00:00Z', 'u', now())`,
    );
    const read = await t.prisma.shift.findUniqueOrThrow({ where: { id: a } });
    expect(read.startAt.toISOString()).toBe('2027-01-11T02:00:00.000Z');

    const b = randomUUID();
    await t.prisma.shift.create({
      data: {
        id: b,
        restaurantId: 'r-utc',
        positionId: pos,
        startAt: new Date('2027-02-01T03:00:00Z'),
        endAt: new Date('2027-02-01T05:00:00Z'),
        createdBy: 'u',
      },
    });
    const res = await t.query(`SELECT to_char(start_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI') AS s FROM shift WHERE id = $1`, [b]);
    expect((res.rows[0] as { s: string }).s).toBe('2027-02-01T03:00');
  });
});
