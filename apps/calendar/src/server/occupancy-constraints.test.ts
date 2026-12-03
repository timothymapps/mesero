// T400 verify: occupancy constraints from migration 001_occupancy_constraints_manual, on real Postgres.
// Raw SQL so the exact SQLSTATE is asserted: 23P01 exclusion_violation, 23514 check_violation.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createCalendarTestDb, CALENDAR_TEST_DB_URL, type CalendarTestDb } from '../test/calendar-test-db';

const run = CALENDAR_TEST_DB_URL ? describe : describe.skip;

const U1 = '00000000-0000-4000-8000-0000000000e1';
const U2 = '00000000-0000-4000-8000-0000000000e2';
const R_A = '00000000-0000-4000-8000-0000000000a1';
const R_B = '00000000-0000-4000-8000-0000000000a2';
const SHIFT_1 = '00000000-0000-4000-8000-0000000000f1';
const SHIFT_2 = '00000000-0000-4000-8000-0000000000f2';

run('occupancy constraints (real Postgres)', () => {
  let t: CalendarTestDb;

  beforeAll(async () => {
    t = await createCalendarTestDb();
  });
  afterAll(async () => {
    await t?.close();
  });
  beforeEach(async () => {
    await t.query('DELETE FROM occupancy_block');
    await t.query('DELETE FROM availability_rule');
  });

  type Block = {
    id?: string;
    user?: string;
    start: string;
    end: string;
    kind?: 'SHIFT' | 'RESERVED' | 'IMPORTED_BUSY';
    source?: string | null;
    restaurant?: string | null;
    expires?: string | null;
    replaces?: string | null;
  };
  const insert = (b: Block) => {
    const kind = b.kind ?? 'SHIFT';
    const restaurant = b.restaurant !== undefined ? b.restaurant : kind === 'IMPORTED_BUSY' ? null : R_A;
    const source = b.source !== undefined ? b.source : kind === 'SHIFT' ? randomUUID() : null;
    const expires = b.expires !== undefined ? b.expires : kind === 'RESERVED' ? '2099-01-01T00:00Z' : null;
    return t.query(
      `INSERT INTO occupancy_block (id, user_id, start_at, end_at, kind, source_id, restaurant_id, reservation_expires_at, replaces_block_id)
       VALUES ($1, $2, $3, $4, $5::"OccupancyKind", $6, $7, $8, $9)`,
      [b.id ?? randomUUID(), b.user ?? U1, b.start, b.end, kind, source, restaurant, expires, b.replaces ?? null],
    );
  };
  const sqlstate = (p: Promise<unknown>) =>
    p.then(
      () => 'ok',
      (e: { code?: string }) => e.code,
    );

  it('two restaurants cannot hold overlapping SHIFT blocks for one person (23P01)', async () => {
    await insert({ start: '2027-01-10T14:00Z', end: '2027-01-10T22:00Z', restaurant: R_A });
    expect(await sqlstate(insert({ start: '2027-01-10T21:00Z', end: '2027-01-11T02:00Z', restaurant: R_B }))).toBe('23P01');
  });

  it('a RESERVED block conflicts with a SHIFT and with another RESERVED block', async () => {
    await insert({ start: '2027-01-10T14:00Z', end: '2027-01-10T22:00Z' });
    expect(await sqlstate(insert({ kind: 'RESERVED', start: '2027-01-10T15:00Z', end: '2027-01-10T16:00Z' }))).toBe('23P01');
    await insert({ kind: 'RESERVED', start: '2027-01-11T10:00Z', end: '2027-01-11T12:00Z' });
    expect(
      await sqlstate(insert({ kind: 'RESERVED', start: '2027-01-11T11:00Z', end: '2027-01-11T13:00Z', restaurant: R_B })),
    ).toBe('23P01');
  });

  it('adjacent blocks are allowed (half-open ranges)', async () => {
    await insert({ start: '2027-01-10T14:00Z', end: '2027-01-10T18:00Z' });
    expect(await sqlstate(insert({ start: '2027-01-10T18:00Z', end: '2027-01-10T22:00Z' }))).toBe('ok');
  });

  it('different people may overlap', async () => {
    await insert({ start: '2027-01-10T14:00Z', end: '2027-01-10T18:00Z' });
    expect(await sqlstate(insert({ user: U2, start: '2027-01-10T14:00Z', end: '2027-01-10T18:00Z' }))).toBe('ok');
  });

  it('IMPORTED_BUSY is outside the constraint (checked by the reserve function instead)', async () => {
    await insert({ kind: 'IMPORTED_BUSY', start: '2027-01-10T14:00Z', end: '2027-01-10T18:00Z' });
    expect(await sqlstate(insert({ kind: 'IMPORTED_BUSY', start: '2027-01-10T15:00Z', end: '2027-01-10T19:00Z' }))).toBe('ok');
    expect(await sqlstate(insert({ start: '2027-01-10T15:00Z', end: '2027-01-10T16:00Z' }))).toBe('ok');
  });

  it('a reservation for the SAME shift may overlap its current block (moving a shift); another shift may not', async () => {
    const old = randomUUID();
    await insert({ id: old, source: SHIFT_1, start: '2027-01-10T14:00Z', end: '2027-01-10T18:00Z' });
    expect(
      await sqlstate(
        insert({ kind: 'RESERVED', source: SHIFT_1, replaces: old, start: '2027-01-10T15:00Z', end: '2027-01-10T19:00Z' }),
      ),
    ).toBe('ok');
    expect(await sqlstate(insert({ source: SHIFT_2, start: '2027-01-10T16:00Z', end: '2027-01-10T17:00Z' }))).toBe('23P01');
  });

  it('end must be after start (23514)', async () => {
    expect(await sqlstate(insert({ start: '2027-01-10T14:00Z', end: '2027-01-10T14:00Z' }))).toBe('23514');
  });

  it('row shape per kind is enforced (23514)', async () => {
    // RESERVED without an expiry, SHIFT without a source, IMPORTED_BUSY with a restaurant.
    expect(await sqlstate(insert({ kind: 'RESERVED', expires: null, start: '2027-01-10T14:00Z', end: '2027-01-10T15:00Z' }))).toBe('23514');
    expect(await sqlstate(insert({ kind: 'SHIFT', source: null, start: '2027-01-10T14:00Z', end: '2027-01-10T15:00Z' }))).toBe('23514');
    expect(
      await sqlstate(insert({ kind: 'IMPORTED_BUSY', restaurant: R_A, start: '2027-01-10T14:00Z', end: '2027-01-10T15:00Z' })),
    ).toBe('23514');
  });

  it('availability rule shape: WEEKLY needs weekday and minutes in range; ONE_OFF needs an ordered range', async () => {
    const rule = (kind: string, weekday: number | null, sm: number | null, em: number | null, s: string | null, e: string | null) =>
      sqlstate(
        t.query(
          `INSERT INTO availability_rule (id, user_id, kind, weekday, start_minute, end_minute, start_at, end_at)
           VALUES (gen_random_uuid(), $1, $2::"RuleKind", $3, $4, $5, $6, $7)`,
          [U1, kind, weekday, sm, em, s, e],
        ),
      );
    expect(await rule('WEEKLY', 0, 540, 1020, null, null)).toBe('ok');
    expect(await rule('WEEKLY', 6, 0, 1440, null, null)).toBe('ok');
    expect(await rule('WEEKLY', 7, 540, 1020, null, null)).toBe('23514');
    expect(await rule('WEEKLY', 1, 1020, 540, null, null)).toBe('23514');
    expect(await rule('WEEKLY', null, 540, 1020, null, null)).toBe('23514');
    expect(await rule('ONE_OFF', null, null, null, '2027-01-10T14:00Z', '2027-01-10T18:00Z')).toBe('ok');
    expect(await rule('ONE_OFF', null, null, null, '2027-01-10T18:00Z', '2027-01-10T14:00Z')).toBe('23514');
    expect(await rule('ONE_OFF', 1, null, null, '2027-01-10T14:00Z', '2027-01-10T18:00Z')).toBe('23514');
  });
});
