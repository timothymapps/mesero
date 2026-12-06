// T1604 on real Postgres: time-off and swap requests write one outbox event per transition, in the same transaction
// as the change. Payloads carry ids, people and times, never the time-off reason.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createWorkforceTestDb, WORKFORCE_TEST_DB_URL, type WorkforceTestDb } from '../../test/workforce-test-db';
import { InMemoryCalendar } from '../shifts/calendar';
import { createShift, type Actor, type ShiftDeps } from '../shifts/service';
import { createTimeOff, cancelTimeOff, decideTimeOff } from '../time-off/time-off';
import { cancelSwap, createSwap, decideSwap } from '../swaps/swaps';

const run = WORKFORCE_TEST_DB_URL ? describe : describe.skip;

const R = '00000000-0000-4000-8000-0000000000a1';
const POS = '00000000-0000-4000-8000-0000000000c1';
const OWNER: Actor = { userId: '00000000-0000-4000-8000-0000000000d1', tenantId: R };
const ANA = { staffId: '00000000-0000-4000-8000-0000000000b1', userId: '00000000-0000-4000-8000-0000000000e1' };
const BEN = { staffId: '00000000-0000-4000-8000-0000000000b2', userId: '00000000-0000-4000-8000-0000000000e2' };
const ana: Actor = { userId: ANA.userId, tenantId: R };
const SECRET_REASON = 'consulta medica privada';

run('time-off and swap request events (real Postgres)', () => {
  let t: WorkforceTestDb;
  let deps: ShiftDeps;
  let calendar: InMemoryCalendar;

  const events = async (prefix: string) =>
    (
      await t.query(
        `SELECT type, aggregate_id, aggregate_version, payload FROM outbox_event WHERE type LIKE $1 ORDER BY seq`,
        [`${prefix}%`],
      )
    ).rows as { type: string; aggregate_id: string; aggregate_version: number; payload: Record<string, unknown> }[];

  beforeAll(async () => {
    t = await createWorkforceTestDb();
    await t.query(`INSERT INTO position (id, restaurant_id, code, label) VALUES ($1, $2, 'SERVER', 'Mesero')`, [POS, R]);
    for (const [s, name] of [
      [ANA, 'Ana Ruiz'],
      [BEN, 'Ben Soto'],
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
    await t.query('DELETE FROM swap_request; DELETE FROM time_off_request; DELETE FROM shift; DELETE FROM outbox_event');
    calendar = new InMemoryCalendar();
    deps = { prisma: t.prisma, calendar };
  });

  const OFF = { restaurantId: R, startAt: '2027-02-01T00:00:00.000Z', endAt: '2027-02-03T00:00:00.000Z', reason: SECRET_REASON };

  it('time off: requested, then approved, with the requester and no reason in the payload (E-T1604)', async () => {
    const created = await createTimeOff(t.prisma, ana, OFF);
    const id = created.body.id;
    let ev = await events('workforce.time_off');
    expect(ev).toHaveLength(1);
    expect(ev[0]).toMatchObject({ type: 'workforce.time_off.requested', aggregate_id: id, aggregate_version: 1 });
    expect(ev[0]!.payload).toMatchObject({ timeOffId: id, restaurantId: R, staffId: ANA.staffId, userId: ANA.userId, status: 'PENDING' });
    expect(JSON.stringify(ev)).not.toContain(SECRET_REASON);

    await decideTimeOff(t.prisma, OWNER, id, { decision: 'APPROVED' });
    ev = await events('workforce.time_off');
    expect(ev.map((e) => e.type)).toEqual(['workforce.time_off.requested', 'workforce.time_off.approved']);
    expect(ev[1]).toMatchObject({ aggregate_version: 2, payload: { status: 'APPROVED', userId: ANA.userId } });
  });

  it('time off: rejected and cancelled transitions each write one event; a repeat cancel writes none', async () => {
    const denied = (await createTimeOff(t.prisma, ana, OFF)).body.id;
    await decideTimeOff(t.prisma, OWNER, denied, { decision: 'DENIED' });
    const withdrawn = (await createTimeOff(t.prisma, ana, OFF)).body.id;
    await cancelTimeOff(t.prisma, ana, withdrawn);
    await cancelTimeOff(t.prisma, ana, withdrawn); // already cancelled: no second event
    const types = (await events('workforce.time_off')).map((e) => `${e.aggregate_id}:${e.type}`);
    expect(types).toEqual([
      `${denied}:workforce.time_off.requested`,
      `${denied}:workforce.time_off.rejected`,
      `${withdrawn}:workforce.time_off.requested`,
      `${withdrawn}:workforce.time_off.cancelled`,
    ]);
  });

  it('a refused decision writes no event (the change rolled back with it)', async () => {
    const id = (await createTimeOff(t.prisma, ana, OFF)).body.id;
    await expect(decideTimeOff(t.prisma, ana, id, { decision: 'APPROVED' })).rejects.toMatchObject({ code: 'SELF_DECISION' });
    expect((await events('workforce.time_off')).map((e) => e.type)).toEqual(['workforce.time_off.requested']);
  });

  it('swap: requested names the colleague and the shift, then denied, with an event per transition', async () => {
    const shift = await createShift(deps, OWNER, {
      restaurantId: R,
      positionId: POS,
      startAt: '2027-02-05T14:00:00Z',
      endAt: '2027-02-05T22:00:00Z',
      staffId: ANA.staffId,
    });
    const swap = await createSwap(t.prisma, ana, { shiftId: shift.body.id, toStaffId: BEN.staffId });
    const sid = swap.body.id;
    let ev = await events('workforce.swap');
    expect(ev).toHaveLength(1);
    expect(ev[0]).toMatchObject({ type: 'workforce.swap.requested', aggregate_id: sid, aggregate_version: 1 });
    expect(ev[0]!.payload).toMatchObject({
      swapId: sid,
      fromUserId: ANA.userId,
      toUserId: BEN.userId,
      shiftStartAt: '2027-02-05T14:00:00.000Z',
      status: 'PENDING',
    });

    await decideSwap(deps, OWNER, sid, { decision: 'DENIED' });
    ev = await events('workforce.swap');
    expect(ev.map((e) => e.type)).toEqual(['workforce.swap.requested', 'workforce.swap.rejected']);
    expect(ev[1]).toMatchObject({ aggregate_version: 2, payload: { status: 'DENIED' } });
  });

  it('swap: approved (inside the shift move) and cancelled', async () => {
    const first = await createShift(deps, OWNER, {
      restaurantId: R,
      positionId: POS,
      startAt: '2027-02-06T14:00:00Z',
      endAt: '2027-02-06T22:00:00Z',
      staffId: ANA.staffId,
    });
    const approvedId = (await createSwap(t.prisma, ana, { shiftId: first.body.id, toStaffId: BEN.staffId })).body.id;
    await decideSwap(deps, OWNER, approvedId, { decision: 'APPROVED' });

    const second = await createShift(deps, OWNER, {
      restaurantId: R,
      positionId: POS,
      startAt: '2027-02-07T14:00:00Z',
      endAt: '2027-02-07T22:00:00Z',
      staffId: ANA.staffId,
    });
    const cancelledId = (await createSwap(t.prisma, ana, { shiftId: second.body.id, toStaffId: BEN.staffId })).body.id;
    await cancelSwap(t.prisma, ana, cancelledId);

    const ev = await events('workforce.swap');
    expect(ev.map((e) => `${e.aggregate_id}:${e.type}`)).toEqual([
      `${approvedId}:workforce.swap.requested`,
      `${approvedId}:workforce.swap.approved`,
      `${cancelledId}:workforce.swap.requested`,
      `${cancelledId}:workforce.swap.cancelled`,
    ]);
    const approved = ev[1];
    expect(approved?.payload).toMatchObject({ fromUserId: ANA.userId, toUserId: BEN.userId, status: 'APPROVED' });
    expect(ev[3]!.payload).toMatchObject({ toUserId: BEN.userId, status: 'CANCELLED' });
  });
  it('T1607: Calendar commit fails on approve → no swap.approved is written; the swap is PENDING again', async () => {
    const shift = await createShift(deps, OWNER, {
      restaurantId: R,
      positionId: POS,
      startAt: '2027-02-08T14:00:00Z',
      endAt: '2027-02-08T22:00:00Z',
      staffId: ANA.staffId,
    });
    const sid = (await createSwap(t.prisma, ana, { shiftId: shift.body.id, toStaffId: BEN.staffId })).body.id;
    calendar.failNextCommit = 2; // first try + one retry
    await expect(decideSwap(deps, OWNER, sid, { decision: 'APPROVED' })).rejects.toMatchObject({ code: 'UNAVAILABLE' });

    // Announced state = final state: only "requested" exists, and the swap is still pending with no decision.
    expect((await events('workforce.swap')).map((e) => e.type)).toEqual(['workforce.swap.requested']);
    expect(await t.prisma.swapRequest.findUniqueOrThrow({ where: { id: sid } })).toMatchObject({
      status: 'PENDING',
      decidedBy: null,
      decidedAt: null,
    });
    expect((await t.prisma.shift.findUniqueOrThrow({ where: { id: shift.body.id } })).staffId).toBe(ANA.staffId);
    // The shift side: the rollback's .changed names Ben (told "Tienes un turno nuevo") and is marked reverted.
    const shiftEvents = await events('workforce.shift');
    expect(shiftEvents.map((e) => e.type)).toEqual(['workforce.shift.assigned', 'workforce.shift.assigned', 'workforce.shift.changed']);
    expect(shiftEvents[2]!.payload).toMatchObject({ userId: ANA.userId, previousUserId: BEN.userId, reverted: true });

    // A later approve that goes through writes exactly one approved event (version 2, as on the first try).
    const ok = await decideSwap(deps, OWNER, sid, { decision: 'APPROVED' });
    expect(ok.body.status).toBe('APPROVED');
    let ev = await events('workforce.swap');
    expect(ev.map((e) => `${e.type}:${e.aggregate_version}`)).toEqual(['workforce.swap.requested:1', 'workforce.swap.approved:2']);
    expect(ev[1]!.payload).toMatchObject({ fromUserId: ANA.userId, toUserId: BEN.userId, status: 'APPROVED' });
    expect((await t.prisma.swapRequest.findUniqueOrThrow({ where: { id: sid } })).decidedAt).not.toBeNull();

    // Repeating the approval (a retried request) is refused and writes nothing more.
    await expect(decideSwap(deps, OWNER, sid, { decision: 'APPROVED' })).rejects.toMatchObject({ code: 'CONFLICT' });
    ev = await events('workforce.swap');
    expect(ev).toHaveLength(2);
  });

  it('T1607: the approved event is written after the shift move, in a later transaction than the .assigned event', async () => {
    const shift = await createShift(deps, OWNER, {
      restaurantId: R,
      positionId: POS,
      startAt: '2027-02-09T14:00:00Z',
      endAt: '2027-02-09T22:00:00Z',
      staffId: ANA.staffId,
    });
    const sid = (await createSwap(t.prisma, ana, { shiftId: shift.body.id, toStaffId: BEN.staffId })).body.id;
    await decideSwap(deps, OWNER, sid, { decision: 'APPROVED' });
    const rows = (
      await t.query(
        `SELECT type, txid FROM (SELECT type, seq, xmin::text AS txid FROM outbox_event) o
          WHERE type IN ('workforce.shift.assigned', 'workforce.swap.approved') ORDER BY seq`,
      )
    ).rows as { type: string; txid: string }[];
    const moved = rows.filter((r) => r.type === 'workforce.shift.assigned').at(-1)!;
    const approved = rows.find((r) => r.type === 'workforce.swap.approved')!;
    expect(rows.indexOf(approved)).toBeGreaterThan(rows.indexOf(moved));
    expect(approved.txid).not.toBe(moved.txid);
  });
});
