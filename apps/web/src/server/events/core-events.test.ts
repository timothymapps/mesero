// T211: state change → outbox row (same tx) → drain → bus, exactly once. Plus routing and payload privacy.
import { drainOutbox, InMemoryBus } from '@mesero/events';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '../../generated/prisma/client';
import { CORE_TEST_DB_URL, createCoreTestDb, type CoreTestDb } from '../../test/core-test-db';

const state = vi.hoisted(() => ({
  prisma: undefined as unknown as PrismaClient,
  session: null as null | { id: string; name: string; phoneVerified: boolean; isPlatformAdmin: boolean },
}));
vi.mock('server-only', () => ({}));
vi.mock(import('lib/db'), async (orig) => ({ ...(await orig()), db: () => state.prisma }));
vi.mock('lib/session', () => ({ getSession: async () => state.session }));
vi.mock('next/cache', () => ({ revalidatePath: () => {} }));

const { createRestaurant, updateRestaurant } = await import('../../actions/restaurants');
const { transitionMembership } = await import('../hiring/service');
const { emitPhoneVerified } = await import('./core-events');
const { coreEventsDb, outboxFor } = await import('./outbox');
const { CORE_EVENT_ROUTES, qstashRoutes } = await import('./bus');

describe('event routing (Appendix B)', () => {
  it('phone_verified goes to Notifications only; grants go nowhere', () => {
    expect(CORE_EVENT_ROUTES['core.user.phone_verified']).toEqual(['notifications']);
    expect(CORE_EVENT_ROUTES['core.contact_grant.created']).toBeUndefined();
    expect(CORE_EVENT_ROUTES['core.contact_grant.revoked']).toBeUndefined();
    expect(CORE_EVENT_ROUTES['core.restaurant.updated']).toEqual(['marketplace', 'calendar']);
  });

  it('builds QStash destinations from configured URLs and skips undeployed consumers', () => {
    const routes = qstashRoutes({
      EVENT_BUS: 'qstash',
      MARKETPLACE_URL: 'https://mkt.test/',
      NOTIFICATIONS_URL: 'https://ntf.test',
    });
    expect(routes['core.user.phone_verified']).toEqual([{ name: 'notifications', url: 'https://ntf.test/api/internal/events' }]);
    expect(routes['core.membership.activated']).toEqual([{ name: 'notifications', url: 'https://ntf.test/api/internal/events' }]);
    expect(routes['core.restaurant.updated']).toEqual([{ name: 'marketplace', url: 'https://mkt.test/api/internal/events' }]);
  });
});

const run = CORE_TEST_DB_URL ? describe : describe.skip;

run('outbox → drain → bus (real Postgres)', () => {
  let t: CoreTestDb;
  beforeAll(async () => {
    t = await createCoreTestDb();
    state.prisma = t.prisma;
    await t.prisma.user.createMany({
      data: [
        { id: 'own', name: 'Owner', email: 'own@t.invalid' },
        { id: 'w', name: 'Worker W', email: 'w@t.invalid', phoneNumber: '+17875550177', phoneNumberVerified: true },
      ],
    });
  });
  afterAll(async () => {
    await t?.close();
  });

  it('T211_activate_membership_is_delivered_once', async () => {
    state.session = { id: 'own', name: 'Owner', phoneVerified: true, isPlatformAdmin: false };
    const created = await createRestaurant({ name: 'La Fonda', townCode: 'PONCE', addressLine: 'Calle Secreta 9', zipCode: '00731', tipPolicy: 'POOLED' });
    if (!created.ok) throw new Error('create failed');
    const r = created.restaurantId;
    const m = await t.prisma.membership.create({ data: { userId: 'w', restaurantId: r, role: 'STAFF', status: 'PENDING' } });
    await transitionMembership(t.prisma, 'own', m.id, 'ACTIVE', { subscriptionRequired: false });

    const rows = await t.prisma.outboxEvent.findMany({ where: { aggregateId: m.id } });
    expect(rows.map((x) => x.type)).toEqual(['core.membership.activated']);
    expect(rows[0]!.publishedAt).toBeNull();

    const bus = new InMemoryBus();
    const db = coreEventsDb(t.prisma);
    await drainOutbox({ db, bus });
    await drainOutbox({ db, bus }); // second run must not re-publish
    // The owner created with the restaurant is announced too (T1106); this test is about the hire.
    const delivered = bus.published.filter((e) => e.type === 'core.membership.activated' && e.aggregateId === m.id);
    expect(delivered).toHaveLength(1);
    expect(delivered[0]).toMatchObject({ aggregateId: m.id, tenantId: r, data: { userId: 'w', displayName: 'Worker W' } });
    expect((await t.prisma.outboxEvent.findFirstOrThrow({ where: { aggregateId: m.id } })).publishedAt).toBeInstanceOf(Date);
  });

  it('T1106 creating a restaurant announces its OWNER membership, so Notifications can find the owner', async () => {
    state.session = { id: 'own', name: 'Owner', phoneVerified: true, isPlatformAdmin: false };
    const created = await createRestaurant({ name: 'La Ceiba', townCode: 'PONCE', addressLine: 'Calle Real 1', zipCode: '00731', tipPolicy: 'POOLED' });
    if (!created.ok) throw new Error('create failed');
    const owner = await t.prisma.membership.findFirstOrThrow({ where: { restaurantId: created.restaurantId, role: 'OWNER' } });
    const rows = await t.prisma.outboxEvent.findMany({ where: { aggregateId: owner.id, type: 'core.membership.activated' } });
    expect(rows).toHaveLength(1);
    expect(rows[0]!.payload).toMatchObject({ membershipId: owner.id, userId: 'own', restaurantId: created.restaurantId, role: 'OWNER', displayName: 'Owner' });
  });

  it('create and update restaurant emit core.restaurant.updated with public fields only (no addressLine)', async () => {
    state.session = { id: 'own', name: 'Owner', phoneVerified: true, isPlatformAdmin: false };
    const created = await createRestaurant({ name: 'El Patio', townCode: 'CAGUAS', addressLine: 'Calle Privada 7', addressLine2: 'Piso 2', zipCode: '00725', latitude: '18.2341', longitude: '-66.0485', tipPolicy: 'NONE' });
    if (!created.ok) throw new Error('create failed');
    await updateRestaurant(created.restaurantId, { tipPolicy: 'INDIVIDUAL', tipNote: 'Cada quien la suya', isListed: true, cuisineTypes: ['PARRILLA'] });
    const evs = await t.prisma.outboxEvent.findMany({
      where: { aggregateId: created.restaurantId, type: 'core.restaurant.updated' },
      orderBy: { seq: 'asc' },
    });
    expect(evs.map((e) => e.aggregateVersion)).toEqual([1, 2]);
    expect(evs[0]!.payload).toMatchObject({ cuisineTypes: [] });
    expect(evs[1]!.payload).toMatchObject({ tipPolicy: 'INDIVIDUAL', tipNote: 'Cada quien la suya', isListed: true, cuisineTypes: ['PARRILLA'], version: 2 });
    for (const e of evs) {
      // T1500: the location never leaves Core in an event.
      expect(JSON.stringify(e.payload)).not.toMatch(/Calle Privada|addressLine|Piso 2|00725|zipCode|latitude|longitude|18\.2341|66\.0485/);
    }
  });

  it('a failed update leaves no event behind (same transaction)', async () => {
    state.session = { id: 'own', name: 'Owner', phoneVerified: true, isPlatformAdmin: false };
    const created = await createRestaurant({ name: 'Rollback', townCode: 'PONCE', latitude: '18.0119', longitude: '-66.6141', tipPolicy: 'NONE' });
    if (!created.ok) throw new Error('create failed');
    // An invalid town code in the DB makes the event payload fail validation → the whole tx rolls back.
    await t.prisma.restaurant.update({ where: { id: created.restaurantId }, data: { townCode: 'ATLANTIS' } });
    await expect(updateRestaurant(created.restaurantId, { name: 'Nuevo nombre' })).rejects.toThrow();
    expect((await t.prisma.restaurant.findUniqueOrThrow({ where: { id: created.restaurantId } })).name).toBe('Rollback');
    expect(await t.prisma.outboxEvent.count({ where: { aggregateId: created.restaurantId } })).toBe(1);
  });

  it('phone_verified carries {userId, phoneE164} and is the only Core event with a phone', async () => {
    await t.prisma.$transaction((tx) => emitPhoneVerified(outboxFor(t.prisma, tx), 'w', '+17875550177', new Date(1_800_000_000_000)));
    const ev = await t.prisma.outboxEvent.findFirstOrThrow({ where: { type: 'core.user.phone_verified' } });
    expect(ev.payload).toEqual({ userId: 'w', phoneE164: '+17875550177' });
    expect(ev.aggregateVersion).toBe(1_800_000_000);
    const others = await t.prisma.outboxEvent.findMany({ where: { type: { not: 'core.user.phone_verified' } } });
    for (const o of others) expect(JSON.stringify(o.payload)).not.toContain('+1787');
  });
});
