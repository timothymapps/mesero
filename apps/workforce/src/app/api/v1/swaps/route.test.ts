// Shift swaps (T304) on real Postgres: request rules, decisions, the reassign saga and its compensation.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '../../../../generated/prisma/client';
import { InMemoryCalendar } from '../../../../server/shifts/calendar';
import { createWorkforceTestDb, WORKFORCE_TEST_DB_URL, type WorkforceTestDb } from '../../../../test/workforce-test-db';
import { apiRequest, authFor, expectProblem, makeKeys, noParams, withId, type TestKeys } from '../../../../test/http-fixtures';
import { GET, POST } from './route';
import { POST as decisionPOST } from './[id]/decision/route';
import { POST as cancelPOST } from './[id]/cancel/route';

const state = vi.hoisted(() => ({
  prisma: undefined as unknown as PrismaClient,
  calendar: undefined as unknown as InMemoryCalendar,
  publicKeys: {} as Record<string, string>,
}));
vi.mock('../../../../lib/env', () => ({ env: () => ({ SERVICE_PUBLIC_KEYS: state.publicKeys }) }));
vi.mock('../../../../lib/deps', () => ({ shiftDeps: () => ({ prisma: state.prisma, calendar: state.calendar }) }));

const run = WORKFORCE_TEST_DB_URL ? describe : describe.skip;

const R = '00000000-0000-4000-8000-0000000000a1';
const POS = '00000000-0000-4000-8000-0000000000c1';
const ANA = { staffId: '00000000-0000-4000-8000-0000000000b1', userId: '00000000-0000-4000-8000-0000000000e1' };
const BEN = { staffId: '00000000-0000-4000-8000-0000000000b2', userId: '00000000-0000-4000-8000-0000000000e2' };
const MGR = { staffId: '00000000-0000-4000-8000-0000000000b3', userId: '00000000-0000-4000-8000-0000000000e3' };
const READ = ['shifts:read'];
const WRITE = ['shifts:read', 'shifts:write'];
/** A fresh future window per seeded shift (shift_no_overlap forbids two shifts for one person at once). */
let day = 0;
const nextWindow = () => {
  day += 1;
  const d = `2030-03-${String(day).padStart(2, '0')}`;
  return { startAt: `${d}T14:00:00.000Z`, endAt: `${d}T22:00:00.000Z` };
};
const PAST = { startAt: '2020-03-10T14:00:00.000Z', endAt: '2020-03-10T22:00:00.000Z' };

interface SwapJson {
  id: string;
  shiftId: string;
  fromStaffId: string;
  toStaffId: string | null;
  status: string;
}

run('swap routes (real Postgres)', () => {
  let t: WorkforceTestDb;
  let keys: TestKeys;

  beforeAll(async () => {
    keys = await makeKeys();
    state.publicKeys = { web: keys.pub };
    t = await createWorkforceTestDb();
    state.prisma = t.prisma;
    await t.query(`INSERT INTO position (id, restaurant_id, code, label) VALUES ($1, $2, 'SERVER', 'Mesero')`, [POS, R]);
    for (const [s, name] of [
      [ANA, 'Ana Ruiz'],
      [BEN, 'Ben Soto'],
      [MGR, 'Mía Vega'],
    ] as const) {
      await t.query(
        `INSERT INTO staff_ref (membership_id, user_id, restaurant_id, display_name, status, engagement, updated_at)
         VALUES ($1, $2, $3, $4, 'ACTIVE', 'PERMANENT', now())`,
        [s.staffId, s.userId, R, name],
      );
    }
  });

  afterAll(async () => {
    await t?.close();
  });

  beforeEach(async () => {
    day = 0;
    await t.query('DELETE FROM swap_request; DELETE FROM shift; DELETE FROM outbox_event; DELETE FROM idempotency_key');
    state.calendar = new InMemoryCalendar();
  });

  /** Seeds an ASSIGNED shift and returns its id. */
  const seedShift = async (staffId: string | null, window: { startAt: string; endAt: string } = nextWindow()) => {
    const id = randomUUID();
    await t.query(
      `INSERT INTO shift (id, restaurant_id, staff_id, position_id, start_at, end_at, status, source, created_by, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7::"ShiftStatus", 'SCHEDULE', $8, now())`,
      [id, R, staffId, POS, window.startAt, window.endAt, staffId ? 'ASSIGNED' : 'PUBLISHED', MGR.userId],
    );
    return id;
  };

  const shiftRow = async (id: string) =>
    (await t.query('SELECT staff_id, status, version FROM shift WHERE id = $1', [id])).rows[0] as {
      staff_id: string | null;
      status: string;
      version: number;
    };

  const requestSwap = async (userId: string, body: Record<string, unknown>) =>
    POST(apiRequest('POST', '/swaps', { headers: await authFor(keys, userId, READ, R), body }), noParams());

  const decide = async (userId: string, id: string, decision: 'APPROVED' | 'DENIED', scope = WRITE) =>
    decisionPOST(
      apiRequest('POST', `/swaps/${id}/decision`, { headers: await authFor(keys, userId, scope, R), body: { decision } }),
      withId(id),
    );

  const createdSwap = async (shiftId: string): Promise<SwapJson> => {
    const res = await requestSwap(ANA.userId, { shiftId, toStaffId: BEN.staffId });
    expect(res.status).toBe(201);
    return (await res.json()) as SwapJson;
  };

  it('creates a PENDING swap (201) and rejects a missing toStaffId (400)', async () => {
    const shiftId = await seedShift(ANA.staffId);
    const swap = await createdSwap(shiftId);
    expect(swap).toMatchObject({ shiftId, fromStaffId: ANA.staffId, toStaffId: BEN.staffId, status: 'PENDING' });

    const shift2 = await seedShift(ANA.staffId);
    const missing = await requestSwap(ANA.userId, { shiftId: shift2 });
    const problem = await expectProblem(missing, 400, 'VALIDATION');
    expect(problem.fields).toEqual({ toStaffId: 'required' });
  });

  it('a second pending swap for the same shift is 409', async () => {
    const shiftId = await seedShift(ANA.staffId);
    await createdSwap(shiftId);
    await expectProblem(await requestSwap(ANA.userId, { shiftId, toStaffId: BEN.staffId }), 409, 'CONFLICT');
  });

  it('a shift that is not the requester\'s is 422, and a past shift is 409', async () => {
    const theirs = await seedShift(BEN.staffId);
    await expectProblem(await requestSwap(ANA.userId, { shiftId: theirs, toStaffId: MGR.staffId }), 422, 'UNPROCESSABLE');
    const past = await seedShift(ANA.staffId, PAST);
    await expectProblem(await requestSwap(ANA.userId, { shiftId: past, toStaffId: BEN.staffId }), 409, 'CONFLICT');
  });

  it('lists: managers see all, staff see only swaps they are part of', async () => {
    const s1 = await seedShift(ANA.staffId);
    await createdSwap(s1);
    const s2 = await seedShift(MGR.staffId);
    await requestSwap(MGR.userId, { shiftId: s2, toStaffId: BEN.staffId });

    const mgr = await GET(apiRequest('GET', `/swaps?restaurantId=${R}`, { headers: await authFor(keys, MGR.userId, WRITE, R) }), noParams());
    expect(((await mgr.json()) as { items: SwapJson[] }).items).toHaveLength(2);
    const ben = await GET(apiRequest('GET', `/swaps?restaurantId=${R}`, { headers: await authFor(keys, BEN.userId, READ, R) }), noParams());
    expect(((await ben.json()) as { items: SwapJson[] }).items).toHaveLength(2);
    const ana = await GET(apiRequest('GET', `/swaps?restaurantId=${R}&status=PENDING`, { headers: await authFor(keys, ANA.userId, READ, R) }), noParams());
    expect(((await ana.json()) as { items: SwapJson[] }).items.map((i) => i.shiftId)).toEqual([s1]);
  });

  it('a manager denies: DENIED and the shift is unchanged', async () => {
    const shiftId = await seedShift(ANA.staffId);
    const swap = await createdSwap(shiftId);
    const res = await decide(MGR.userId, swap.id, 'DENIED');
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ status: 'DENIED' });
    expect(await shiftRow(shiftId)).toMatchObject({ staff_id: ANA.staffId, version: 1 });
  });

  it('a manager approves: the shift moves to the target, an assigned event is queued, the swap is APPROVED', async () => {
    const shiftId = await seedShift(ANA.staffId);
    const swap = await createdSwap(shiftId);
    const res = await decide(MGR.userId, swap.id, 'APPROVED');
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ id: swap.id, status: 'APPROVED' });
    expect(await shiftRow(shiftId)).toMatchObject({ staff_id: BEN.staffId, status: 'ASSIGNED', version: 2 });
    const events = await t.query(`SELECT type FROM outbox_event WHERE aggregate_id = $1`, [shiftId]);
    expect(events.rows.map((r) => r.type)).toContain('workforce.shift.assigned');

    await expectProblem(await decide(MGR.userId, swap.id, 'APPROVED'), 409, 'CONFLICT');
  });

  it('the from-person cannot decide their own swap, even with a write token (403 SELF_DECISION)', async () => {
    const swap = await createdSwap(await seedShift(ANA.staffId));
    await expectProblem(await decide(ANA.userId, swap.id, 'APPROVED'), 403, 'SELF_DECISION');
  });

  it('a staff-only token cannot decide (403 FORBIDDEN by scope)', async () => {
    const swap = await createdSwap(await seedShift(ANA.staffId));
    await expectProblem(await decide(MGR.userId, swap.id, 'APPROVED', READ), 403, 'FORBIDDEN');
  });

  it('a calendar commit failure on approve is 503 UNAVAILABLE; the swap is PENDING again and the shift stays with the from-person', async () => {
    const shiftId = await seedShift(ANA.staffId);
    const swap = await createdSwap(shiftId);
    state.calendar.failNextCommit = 2;
    await expectProblem(await decide(MGR.userId, swap.id, 'APPROVED'), 503, 'UNAVAILABLE');
    expect(await shiftRow(shiftId)).toMatchObject({ staff_id: ANA.staffId });
    const after = await t.query('SELECT status, decided_by FROM swap_request WHERE id = $1', [swap.id]);
    expect(after.rows[0]).toMatchObject({ status: 'PENDING', decided_by: null });
  });

  const cancel = async (userId: string, id: string, tenant = R) =>
    cancelPOST(apiRequest('POST', `/swaps/${id}/cancel`, { headers: await authFor(keys, userId, READ, tenant) }), withId(id));

  it('T1505: the from-person cancels a pending swap; the shift can be offered again; a decided swap is 409', async () => {
    const shiftId = await seedShift(ANA.staffId);
    const swap = await createdSwap(shiftId);
    const res = await cancel(ANA.userId, swap.id);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ id: swap.id, status: 'CANCELLED' });
    expect((await cancel(ANA.userId, swap.id)).status).toBe(200);
    const again = await createdSwap(shiftId);
    await decide(MGR.userId, again.id, 'DENIED');
    await expectProblem(await cancel(ANA.userId, again.id), 409, 'CONFLICT');
  });

  it('T1505: the to-person, a manager or another restaurant cannot cancel it (404)', async () => {
    const swap = await createdSwap(await seedShift(ANA.staffId));
    await expectProblem(await cancel(BEN.userId, swap.id), 404, 'NOT_FOUND');
    await expectProblem(await cancel(MGR.userId, swap.id), 404, 'NOT_FOUND');
    await expectProblem(await cancel(ANA.userId, swap.id, randomUUID()), 404, 'NOT_FOUND');
    const after = await t.query('SELECT status FROM swap_request WHERE id = $1', [swap.id]);
    expect(after.rows[0]).toEqual({ status: 'PENDING' });
  });
});
