import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CORE_TEST_DB_URL, createCoreTestDb, type CoreTestDb } from '../../test/core-test-db';
import { AuthzError, assertMembership, canRevealPhone, revealPhone } from './core';

const run = CORE_TEST_DB_URL ? describe : describe.skip;

let t: CoreTestDb;
let n = 0;
const uid = (p: string) => `${p}-${++n}`;

async function user(phone: string | null = `+1787555${String(1000 + n).slice(-4)}`, verified = true) {
  const id = uid('u');
  await t.prisma.user.create({
    data: { id, name: id, email: `${id}@test.invalid`, phoneNumber: phone, phoneNumberVerified: verified },
  });
  return id;
}

async function restaurant() {
  const id = uid('r');
  await t.prisma.restaurant.create({ data: { id, name: id, slug: id, townCode: 'SAN_JUAN' } });
  return id;
}

async function member(userId: string, restaurantId: string, role: 'OWNER' | 'MANAGER' | 'STAFF', status = 'ACTIVE') {
  return t.prisma.membership.create({
    data: { userId, restaurantId, role, status: status as 'ACTIVE' },
  });
}

async function hire(workerId: string, restaurantId: string, grant: { expiresAt?: Date; revokedAt?: Date } = {}) {
  const m = await member(workerId, restaurantId, 'STAFF');
  await t.prisma.contactGrant.create({
    data: { restaurantId, workerUserId: workerId, reason: 'HIRE', sourceId: m.id, ...grant },
  });
  return m;
}

const logCount = (restaurantId: string) => t.prisma.contactAccessLog.count({ where: { restaurantId } });

async function expectDenied(viewer: string, r: string, worker: string) {
  expect((await canRevealPhone(t.prisma, viewer, r, worker)).ok).toBe(false);
  await expect(revealPhone(t.prisma, viewer, r, worker)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  expect(await logCount(r)).toBe(0);
}

run('authorization (real Postgres)', () => {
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

  it('E1_owner_gets_phone_of_active_hire_with_live_grant_and_one_log_row', async () => {
    const worker = await user('+17875550123');
    await hire(worker, r);
    expect(await revealPhone(t.prisma, owner, r, worker)).toBe('+17875550123');
    const logs = await t.prisma.contactAccessLog.findMany({ where: { restaurantId: r } });
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({ viewerUserId: owner, workerUserId: worker });
  });

  it('E1_booking_grant_with_future_expiry_reveals', async () => {
    const worker = await user();
    await t.prisma.contactGrant.create({
      data: { restaurantId: r, workerUserId: worker, reason: 'BOOKING', sourceId: 'match-1', expiresAt: new Date(Date.now() + 86_400_000) },
    });
    expect((await canRevealPhone(t.prisma, owner, r, worker)).ok).toBe(true);
  });

  it.each(['PENDING', 'INVITED', 'REJECTED'])('E2_%s_person_not_returned', async (status) => {
    const worker = await user();
    await member(worker, r, 'STAFF', status);
    await expectDenied(owner, r, worker);
  });

  it('E2_grant_whose_source_membership_is_not_active_is_ignored', async () => {
    const worker = await user();
    const m = await member(worker, r, 'STAFF', 'PENDING');
    await t.prisma.contactGrant.create({ data: { restaurantId: r, workerUserId: worker, reason: 'HIRE', sourceId: m.id } });
    await expectDenied(owner, r, worker);
  });

  it('E3_after_membership_ended', async () => {
    const worker = await user();
    const m = await hire(worker, r);
    await t.prisma.membership.update({ where: { id: m.id }, data: { status: 'ENDED', endedAt: new Date() } });
    await expectDenied(owner, r, worker);
  });

  it('E3_grant_revoked', async () => {
    const worker = await user();
    await hire(worker, r, { revokedAt: new Date() });
    await expectDenied(owner, r, worker);
  });

  it('E3_grant_expired', async () => {
    const worker = await user();
    await hire(worker, r, { expiresAt: new Date(Date.now() - 1000) });
    await expectDenied(owner, r, worker);
  });

  it.each(['MANAGER', 'STAFF'] as const)('E4_%s_cannot_get_any_phone', async (role) => {
    const viewer = await user();
    await member(viewer, r, role);
    const worker = await user();
    await hire(worker, r);
    await expectDenied(viewer, r, worker);
  });

  it('E4_ended_owner_cannot_get_phone', async () => {
    const worker = await user();
    await hire(worker, r);
    await t.prisma.membership.updateMany({ where: { userId: owner, restaurantId: r }, data: { status: 'ENDED' } });
    await expectDenied(owner, r, worker);
  });

  it('E5_owner_of_A_cannot_get_worker_hired_only_by_B', async () => {
    const worker = await user();
    const b = await restaurant();
    const ownerB = await user();
    await member(ownerB, b, 'OWNER');
    await hire(worker, b);
    await expectDenied(owner, r, worker);
    // The owner of A naming restaurant B doesn't help either: not an owner there.
    await expect(revealPhone(t.prisma, owner, b, worker)).rejects.toBeInstanceOf(AuthzError);
    expect(await revealPhone(t.prisma, ownerB, b, worker)).toMatch(/^\+1787/);
  });

  it('E6_denials_carry_no_phone_and_unverified_phone_is_never_returned', async () => {
    const worker = await user('+17875550999', false);
    await hire(worker, r);
    const err = await revealPhone(t.prisma, owner, r, worker).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AuthzError);
    expect(JSON.stringify(err) + String(err)).not.toContain('5550999');
    expect(await logCount(r)).toBe(0);
  });

  it('E8_fired_member_is_denied_on_next_call', async () => {
    const mgr = await user();
    const m = await member(mgr, r, 'MANAGER');
    await expect(assertMembership(t.prisma, mgr, r, ['OWNER', 'MANAGER'])).resolves.toMatchObject({ id: m.id });
    await t.prisma.membership.update({ where: { id: m.id }, data: { status: 'ENDED' } });
    await expect(assertMembership(t.prisma, mgr, r)).rejects.toMatchObject({ code: 'NOT_FOUND', status: 404 });
  });

  it('wrong_role_is_forbidden_and_outsider_is_not_found', async () => {
    const staff = await user();
    await member(staff, r, 'STAFF');
    await expect(assertMembership(t.prisma, staff, r, ['OWNER'])).rejects.toMatchObject({ code: 'FORBIDDEN', status: 403 });
    const outsider = await user();
    await expect(assertMembership(t.prisma, outsider, r)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('viewer_cannot_reveal_self_through_this_path', async () => {
    expect((await canRevealPhone(t.prisma, owner, r, owner)).ok).toBe(false);
  });
});
