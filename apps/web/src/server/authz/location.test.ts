// revealLocation (T1500) against real Postgres: who may see a restaurant's address and pin.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CORE_TEST_DB_URL, createCoreTestDb, type CoreTestDb } from '../../test/core-test-db';
import { LOCATION_AFTER_SHIFT_MS, canSeeLocation, revealLocation } from './core';

const run = CORE_TEST_DB_URL ? describe : describe.skip;

const HOUR = 3_600_000;
const DAYS = 3; // CONTACT_GRANT_AFTER_SHIFT_DAYS in these tests
const opts = (now: Date) => ({ grantAfterShiftDays: DAYS, now });

let t: CoreTestDb;
let n = 0;
const uid = (p: string) => `${p}-loc-${++n}`;

async function user() {
  const id = uid('u');
  await t.prisma.user.create({ data: { id, name: id, email: `${id}@test.invalid` } });
  return id;
}

async function restaurant(location: { addressLine?: string; zipCode?: string; latitude?: string; longitude?: string } = {}) {
  const id = uid('r');
  await t.prisma.restaurant.create({
    data: {
      id,
      name: id,
      slug: id,
      townCode: 'SAN_JUAN',
      addressLine: 'Calle Luna 12',
      addressLine2: 'Local 3',
      zipCode: '00901',
      latitude: '18.465500',
      longitude: '-66.105700',
      ...location,
    },
  });
  return id;
}

async function member(userId: string, restaurantId: string, role: 'OWNER' | 'MANAGER' | 'STAFF', status = 'ACTIVE') {
  await t.prisma.membership.create({ data: { userId, restaurantId, role, status: status as 'ACTIVE' } });
}

/** A BOOKING grant as the match.confirmed consumer writes it: booked at `bookedAt`, shift ending at `shiftEnd`. */
async function booking(workerId: string, restaurantId: string, bookedAt: Date, shiftEnd: Date, extra: { revokedAt?: Date; legacy?: boolean } = {}) {
  await t.prisma.contactGrant.create({
    data: {
      restaurantId,
      workerUserId: workerId,
      reason: 'BOOKING',
      sourceId: uid('match'),
      createdAt: bookedAt,
      expiresAt: new Date(shiftEnd.getTime() + DAYS * 24 * HOUR),
      shiftEndAt: extra.legacy ? null : shiftEnd,
      revokedAt: extra.revokedAt ?? null,
    },
  });
}

run('revealLocation (real Postgres)', () => {
  beforeAll(async () => {
    t = await createCoreTestDb();
  });
  afterAll(async () => {
    await t?.close();
  });

  const now = new Date('2026-12-12T20:00:00Z');
  let r: string;
  beforeEach(async () => {
    r = await restaurant();
  });

  it('E42_owner_manager_and_staff_see_the_address_and_pin', async () => {
    for (const role of ['OWNER', 'MANAGER', 'STAFF'] as const) {
      const viewer = await user();
      await member(viewer, r, role);
      expect(await revealLocation(t.prisma, viewer, r, opts(now))).toEqual({
        townCode: 'SAN_JUAN',
        addressLine: 'Calle Luna 12',
        addressLine2: 'Local 3',
        zipCode: '00901',
        latitude: 18.4655,
        longitude: -66.1057,
      });
    }
  });

  it.each(['PENDING', 'INVITED', 'ENDED', 'REJECTED'])('a %s member sees nothing', async (status) => {
    const viewer = await user();
    await member(viewer, r, 'STAFF', status);
    expect(await revealLocation(t.prisma, viewer, r, opts(now))).toBeNull();
  });

  it('E42_booked_gig_worker_sees_it_from_booking_until_24h_after_the_shift', async () => {
    const worker = await user();
    const shiftEnd = new Date(now.getTime() + 6 * HOUR);
    await booking(worker, r, new Date(now.getTime() - HOUR), shiftEnd);
    expect(await revealLocation(t.prisma, worker, r, opts(now))).toMatchObject({ addressLine: 'Calle Luna 12', latitude: 18.4655 });
    // Still visible just before the 24 h mark, gone at it (the grant itself lives 3 days for the phone).
    expect(await canSeeLocation(t.prisma, worker, r, opts(new Date(shiftEnd.getTime() + LOCATION_AFTER_SHIFT_MS - 1)))).toBe(true);
    expect(await canSeeLocation(t.prisma, worker, r, opts(new Date(shiftEnd.getTime() + LOCATION_AFTER_SHIFT_MS)))).toBe(false);
    // Not before the booking existed.
    expect(await canSeeLocation(t.prisma, worker, r, opts(new Date(now.getTime() - 2 * HOUR)))).toBe(false);
  });

  it('E42_worker_after_the_window_sees_nothing', async () => {
    const worker = await user();
    const shiftEnd = new Date(now.getTime() - 25 * HOUR);
    await booking(worker, r, new Date(shiftEnd.getTime() - 48 * HOUR), shiftEnd);
    expect(await revealLocation(t.prisma, worker, r, opts(now))).toBeNull();
  });

  it('a grant made before T1500 (no shiftEndAt) derives the shift end from its expiry', async () => {
    const worker = await user();
    const shiftEnd = new Date(now.getTime() - 23 * HOUR);
    await booking(worker, r, new Date(shiftEnd.getTime() - 48 * HOUR), shiftEnd, { legacy: true });
    expect(await canSeeLocation(t.prisma, worker, r, opts(now))).toBe(true);
    expect(await canSeeLocation(t.prisma, worker, r, opts(new Date(now.getTime() + 2 * HOUR)))).toBe(false);
  });

  it('a revoked booking grant shows nothing', async () => {
    const worker = await user();
    await booking(worker, r, new Date(now.getTime() - HOUR), new Date(now.getTime() + 6 * HOUR), { revokedAt: now });
    expect(await revealLocation(t.prisma, worker, r, opts(now))).toBeNull();
  });

  it('E42_unrelated_worker_and_a_worker_booked_elsewhere_see_nothing', async () => {
    const stranger = await user();
    expect(await revealLocation(t.prisma, stranger, r, opts(now))).toBeNull();
    const other = await restaurant();
    const bookedElsewhere = await user();
    await booking(bookedElsewhere, other, new Date(now.getTime() - HOUR), new Date(now.getTime() + 6 * HOUR));
    expect(await revealLocation(t.prisma, bookedElsewhere, r, opts(now))).toBeNull();
    expect(await revealLocation(t.prisma, bookedElsewhere, other, opts(now))).not.toBeNull();
  });

  it('E42_worker_with_a_FAILED_match_sees_nothing', async () => {
    // A FAILED match never reaches Core as match.confirmed, so it has no BOOKING grant: only its offer/application
    // existed. The worker is a plain outsider here.
    const worker = await user();
    await t.prisma.contactGrant.create({
      data: { restaurantId: r, workerUserId: worker, reason: 'HIRE', sourceId: uid('ended-membership'), createdAt: now },
    });
    expect(await revealLocation(t.prisma, worker, r, opts(now))).toBeNull();
  });

  it('address only and pin only come back as stored; a restaurant with neither returns null', async () => {
    const owner = await user();
    const addressOnly = await restaurant({ latitude: undefined, longitude: undefined });
    await t.prisma.restaurant.update({ where: { id: addressOnly }, data: { latitude: null, longitude: null } });
    const pinOnly = await restaurant();
    await t.prisma.restaurant.update({ where: { id: pinOnly }, data: { addressLine: null, addressLine2: null, zipCode: null } });
    const none = await restaurant();
    await t.prisma.restaurant.update({ where: { id: none }, data: { addressLine: null, zipCode: null, latitude: null, longitude: null } });
    for (const id of [addressOnly, pinOnly, none]) await member(owner, id, 'OWNER');
    expect(await revealLocation(t.prisma, owner, addressOnly, opts(now))).toMatchObject({ addressLine: 'Calle Luna 12', latitude: null, longitude: null });
    expect(await revealLocation(t.prisma, owner, pinOnly, opts(now))).toMatchObject({ addressLine: null, latitude: 18.4655, longitude: -66.1057 });
    expect(await revealLocation(t.prisma, owner, none, opts(now))).toBeNull();
  });
});
