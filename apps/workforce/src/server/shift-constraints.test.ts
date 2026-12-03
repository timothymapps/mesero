// T300 verify: shift constraints from migration 001_shift_constraints_manual, on real Postgres.
// Raw SQL so the exact SQLSTATE is asserted: 23P01 exclusion_violation, 23514 check_violation.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createWorkforceTestDb, WORKFORCE_TEST_DB_URL, type WorkforceTestDb } from '../test/workforce-test-db';

const run = WORKFORCE_TEST_DB_URL ? describe : describe.skip;

const R = '00000000-0000-4000-8000-0000000000a1'; // restaurant (ref only)
const STAFF_A = '00000000-0000-4000-8000-0000000000b1';
const STAFF_B = '00000000-0000-4000-8000-0000000000b2';
const POS = '00000000-0000-4000-8000-0000000000c1';
const OWNER = '00000000-0000-4000-8000-0000000000d1';

run('shift constraints (real Postgres)', () => {
  let t: WorkforceTestDb;

  beforeAll(async () => {
    t = await createWorkforceTestDb();
    for (const id of [STAFF_A, STAFF_B]) {
      await t.query(
        `INSERT INTO staff_ref (membership_id, user_id, restaurant_id, display_name, status, engagement, updated_at)
         VALUES ($1, $1, $2, 'Test', 'ACTIVE', 'PERMANENT', now())`,
        [id, R],
      );
    }
  });
  afterAll(async () => {
    await t?.close();
  });
  beforeEach(async () => {
    await t.query('DELETE FROM shift');
  });

  type ShiftRow = {
    staff?: string | null;
    start: string;
    end: string;
    status?: string;
    source?: string;
    rate?: number | null;
  };
  const insert = (s: ShiftRow) =>
    t.query(
      `INSERT INTO shift (id, restaurant_id, staff_id, position_id, start_at, end_at, status, source, hourly_rate_cents, created_by, updated_at)
       VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $6::"ShiftStatus", $7::"ShiftSource", $8, $9, now())`,
      [R, s.staff ?? null, POS, s.start, s.end, s.status ?? 'ASSIGNED', s.source ?? 'SCHEDULE', s.rate ?? null, OWNER],
    );
  const sqlstate = (p: Promise<unknown>) =>
    p.then(
      () => 'ok',
      (e: { code?: string }) => e.code,
    );

  it('rejects two overlapping shifts for the same staff with 23P01', async () => {
    await insert({ staff: STAFF_A, start: '2027-01-10T14:00Z', end: '2027-01-10T22:00Z' });
    expect(await sqlstate(insert({ staff: STAFF_A, start: '2027-01-10T21:00Z', end: '2027-01-11T02:00Z' }))).toBe(
      '23P01',
    );
  });

  it('rejects a shift fully inside another (same staff)', async () => {
    await insert({ staff: STAFF_A, start: '2027-01-10T14:00Z', end: '2027-01-10T22:00Z' });
    expect(await sqlstate(insert({ staff: STAFF_A, start: '2027-01-10T16:00Z', end: '2027-01-10T18:00Z' }))).toBe(
      '23P01',
    );
  });

  it('allows adjacent shifts (half-open ranges)', async () => {
    await insert({ staff: STAFF_A, start: '2027-01-10T14:00Z', end: '2027-01-10T22:00Z' });
    expect(await sqlstate(insert({ staff: STAFF_A, start: '2027-01-10T22:00Z', end: '2027-01-11T02:00Z' }))).toBe('ok');
  });

  it('allows overlapping shifts for different staff', async () => {
    await insert({ staff: STAFF_A, start: '2027-01-10T14:00Z', end: '2027-01-10T22:00Z' });
    expect(await sqlstate(insert({ staff: STAFF_B, start: '2027-01-10T14:00Z', end: '2027-01-10T22:00Z' }))).toBe('ok');
  });

  it('a cancelled shift does not block', async () => {
    await insert({ staff: STAFF_A, start: '2027-01-10T14:00Z', end: '2027-01-10T22:00Z', status: 'CANCELLED' });
    expect(await sqlstate(insert({ staff: STAFF_A, start: '2027-01-10T14:00Z', end: '2027-01-10T22:00Z' }))).toBe('ok');
  });

  it('un-cancelling into an overlap is rejected', async () => {
    await insert({ staff: STAFF_A, start: '2027-01-10T14:00Z', end: '2027-01-10T22:00Z', status: 'CANCELLED' });
    await insert({ staff: STAFF_A, start: '2027-01-10T14:00Z', end: '2027-01-10T22:00Z' });
    expect(await sqlstate(t.query(`UPDATE shift SET status = 'PUBLISHED' WHERE status = 'CANCELLED'`))).toBe('23P01');
  });

  it('open shifts (no staff) never conflict', async () => {
    await insert({ staff: null, start: '2027-01-10T14:00Z', end: '2027-01-10T22:00Z', status: 'PUBLISHED' });
    expect(
      await sqlstate(insert({ staff: null, start: '2027-01-10T14:00Z', end: '2027-01-10T22:00Z', status: 'PUBLISHED' })),
    ).toBe('ok');
  });

  it('rejects a GIG shift without a rate (23514), accepts it with one', async () => {
    const gig = { staff: STAFF_A, start: '2027-01-12T14:00Z', end: '2027-01-12T22:00Z', source: 'GIG' };
    expect(await sqlstate(insert(gig))).toBe('23514');
    expect(await sqlstate(insert({ ...gig, rate: 1500 }))).toBe('ok');
  });

  it('rejects end <= start (23514)', async () => {
    expect(await sqlstate(insert({ staff: STAFF_A, start: '2027-01-10T22:00Z', end: '2027-01-10T22:00Z' }))).toBe(
      '23514',
    );
    expect(await sqlstate(insert({ staff: STAFF_A, start: '2027-01-10T22:00Z', end: '2027-01-10T14:00Z' }))).toBe(
      '23514',
    );
  });

  it('the Prisma client reads and writes the throwaway schema', async () => {
    await insert({ staff: STAFF_A, start: '2027-01-10T14:00Z', end: '2027-01-10T22:00Z' });
    expect(await t.prisma.shift.count()).toBe(1);
    expect((await t.prisma.staffRef.findMany()).map((s) => s.membershipId).sort()).toEqual([STAFF_A, STAFF_B]);
  });
});
