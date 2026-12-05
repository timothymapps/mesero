import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CORE_TEST_DB_URL, createCoreTestDb, type CoreTestDb } from '../../test/core-test-db';
import { canRevealPhone, workersWithLiveGrant } from './core';

// T1302: the boolean "has live grant" check the offers page uses. It must agree with canRevealPhone for the owner.
const run = CORE_TEST_DB_URL ? describe : describe.skip;

let t: CoreTestDb;
let n = 0;
const uid = (p: string) => `${p}-${++n}`;

async function user() {
  const id = uid('u');
  await t.prisma.user.create({
    data: { id, name: id, email: `${id}@test.invalid`, phoneNumber: `+1787556${String(n).padStart(4, '0')}`, phoneNumberVerified: true },
  });
  return id;
}

async function restaurant() {
  const id = uid('r');
  await t.prisma.restaurant.create({ data: { id, name: id, slug: id, townCode: 'SAN_JUAN' } });
  return id;
}

async function member(userId: string, restaurantId: string, role: 'OWNER' | 'STAFF', status: 'ACTIVE' | 'ENDED' = 'ACTIVE') {
  return t.prisma.membership.create({ data: { userId, restaurantId, role, status } });
}

async function booking(restaurantId: string, workerUserId: string, grant: { expiresAt?: Date; revokedAt?: Date } = {}) {
  return t.prisma.contactGrant.create({
    data: { restaurantId, workerUserId, reason: 'BOOKING', sourceId: uid('match'), ...grant },
  });
}

async function hire(restaurantId: string, workerUserId: string, sourceStatus: 'ACTIVE' | 'ENDED' = 'ACTIVE') {
  const m = await member(workerUserId, restaurantId, 'STAFF', sourceStatus);
  await t.prisma.contactGrant.create({ data: { restaurantId, workerUserId, reason: 'HIRE', sourceId: m.id } });
}

run('workersWithLiveGrant (real Postgres)', () => {
  beforeAll(async () => {
    t = await createCoreTestDb();
  });
  afterAll(async () => {
    await t?.close();
  });

  let owner: string;
  let r: string;
  beforeEach(async () => {
    owner = await user();
    r = await restaurant();
    await member(owner, r, 'OWNER');
  });

  it('a BOOKING grant that has not expired is live', async () => {
    const w = await user();
    await booking(r, w, { expiresAt: new Date(Date.now() + 86_400_000) });
    expect(await workersWithLiveGrant(t.prisma, r, [w])).toEqual(new Set([w]));
  });

  it('a BOOKING grant with no expiry is live', async () => {
    const w = await user();
    await booking(r, w);
    expect(await workersWithLiveGrant(t.prisma, r, [w])).toEqual(new Set([w]));
  });

  it('an expired grant is not live', async () => {
    const w = await user();
    await booking(r, w, { expiresAt: new Date(Date.now() - 1000) });
    expect((await workersWithLiveGrant(t.prisma, r, [w])).has(w)).toBe(false);
  });

  it('a revoked grant is not live', async () => {
    const w = await user();
    await booking(r, w, { revokedAt: new Date() });
    expect((await workersWithLiveGrant(t.prisma, r, [w])).has(w)).toBe(false);
  });

  it('a grant at another restaurant is not live here', async () => {
    const w = await user();
    const other = await restaurant();
    await booking(other, w, { expiresAt: new Date(Date.now() + 86_400_000) });
    expect((await workersWithLiveGrant(t.prisma, r, [w])).has(w)).toBe(false);
    expect((await workersWithLiveGrant(t.prisma, other, [w])).has(w)).toBe(true);
  });

  it('a HIRE grant is live only while its source membership is ACTIVE', async () => {
    const active = await user();
    const ended = await user();
    await hire(r, active);
    await hire(r, ended, 'ENDED');
    const live = await workersWithLiveGrant(t.prisma, r, [active, ended]);
    expect(live.has(active)).toBe(true);
    expect(live.has(ended)).toBe(false);
  });

  it('returns only the requested workers that are live, in one set', async () => {
    const a = await user();
    const b = await user();
    const c = await user();
    await booking(r, a);
    await booking(r, b, { expiresAt: new Date(Date.now() - 1000) });
    expect(await workersWithLiveGrant(t.prisma, r, [a, b, c])).toEqual(new Set([a]));
    expect(await workersWithLiveGrant(t.prisma, r, [])).toEqual(new Set());
  });

  it('agrees with canRevealPhone for the owner in every case', async () => {
    const now = new Date();
    const cases = {
      booking: await user(),
      expiredBooking: await user(),
      revokedBooking: await user(),
      activeHire: await user(),
      endedHire: await user(),
      nothing: await user(),
    };
    await booking(r, cases.booking, { expiresAt: new Date(now.getTime() + 60_000) });
    await booking(r, cases.expiredBooking, { expiresAt: new Date(now.getTime() - 60_000) });
    await booking(r, cases.revokedBooking, { revokedAt: now });
    await hire(r, cases.activeHire);
    await hire(r, cases.endedHire, 'ENDED');

    const ids = Object.values(cases);
    const live = await workersWithLiveGrant(t.prisma, r, ids, now);
    for (const id of ids) {
      const decision = await canRevealPhone(t.prisma, owner, r, id, now);
      expect(live.has(id), id).toBe(decision.ok);
    }
  });
});
