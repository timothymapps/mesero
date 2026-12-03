import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '../generated/prisma/client';
import { CORE_TEST_DB_URL, createCoreTestDb, type CoreTestDb } from '../test/core-test-db';

const state = vi.hoisted(() => ({
  prisma: undefined as unknown as PrismaClient,
  session: null as null | { id: string; name: string; phoneVerified: boolean; isPlatformAdmin: boolean },
  subscriptionRequired: true,
}));
const stripe = vi.hoisted(() => ({
  customers: { create: vi.fn(async () => ({ id: 'cus_test_1' })) },
  checkout: { sessions: { create: vi.fn(async () => ({ url: 'https://checkout.stripe.test/cs_1' })) } },
}));

vi.mock('server-only', () => ({}));
vi.mock(import('lib/db'), async (orig) => ({ ...(await orig()), db: () => state.prisma }));
vi.mock(import('../lib/db'), async (orig) => ({ ...(await orig()), db: () => state.prisma }));
vi.mock('lib/session', () => ({ getSession: async () => state.session }));
vi.mock('../lib/session', () => ({ getSession: async () => state.session }));
const fakeEnv = () => ({
  SUBSCRIPTION_REQUIRED: state.subscriptionRequired,
  APP_URL: 'https://app.test/',
  STRIPE_PRICE_ID_SMALL: 'price_s',
  STRIPE_PRICE_ID_MEDIUM: 'price_m',
  STRIPE_PRICE_ID_LARGE: 'price_l',
});
vi.mock('lib/env', () => ({ env: fakeEnv }));
vi.mock('../server/billing/stripe', () => ({ getStripe: () => stripe }));

const { startCheckout } = await import('./billing');

const run = CORE_TEST_DB_URL ? describe : describe.skip;

run('startCheckout', () => {
  let t: CoreTestDb;
  beforeAll(async () => {
    t = await createCoreTestDb();
    state.prisma = t.prisma;
    await t.prisma.user.createMany({
      data: ['own', 'staff'].map((id) => ({ id, name: id, email: `${id}@t.invalid` })),
    });
    await t.prisma.restaurant.create({ data: { id: 'r1', name: 'R', slug: 'r1', townCode: 'PONCE' } });
    await t.prisma.membership.createMany({
      data: [
        { userId: 'own', restaurantId: 'r1', role: 'OWNER', status: 'ACTIVE' },
        { userId: 'staff', restaurantId: 'r1', role: 'STAFF', status: 'ACTIVE' },
      ],
    });
  });
  afterAll(async () => {
    await t?.close();
  });
  beforeEach(() => {
    state.subscriptionRequired = true;
    stripe.customers.create.mockClear();
    stripe.checkout.sessions.create.mockClear();
  });
  const as = (id: string | null) => {
    state.session = id ? { id, name: id, phoneVerified: true, isPlatformAdmin: false } : null;
  };

  it('E28_flag_off_refuses_checkout_without_calling_stripe', async () => {
    as('own');
    state.subscriptionRequired = false;
    expect(await startCheckout({ restaurantId: 'r1', tier: 'SMALL' })).toEqual({ ok: false, code: 'BILLING_DISABLED' });
    expect(stripe.checkout.sessions.create).not.toHaveBeenCalled();
  });

  it('non-owner and signed-out users are refused', async () => {
    as('staff');
    expect(await startCheckout({ restaurantId: 'r1', tier: 'SMALL' })).toEqual({ ok: false, code: 'FORBIDDEN' });
    as(null);
    expect(await startCheckout({ restaurantId: 'r1', tier: 'SMALL' })).toEqual({ ok: false, code: 'FORBIDDEN' });
    expect(stripe.customers.create).not.toHaveBeenCalled();
  });

  it('rejects unknown tiers', async () => {
    as('own');
    expect(await startCheckout({ restaurantId: 'r1', tier: 'HUGE' })).toEqual({ ok: false, code: 'INVALID_INPUT' });
  });

  it('owner: creates the customer once, then a subscription session tagged with the restaurant', async () => {
    as('own');
    expect(await startCheckout({ restaurantId: 'r1', tier: 'MEDIUM' })).toEqual({ ok: true, url: 'https://checkout.stripe.test/cs_1' });
    expect(await startCheckout({ restaurantId: 'r1', tier: 'MEDIUM' })).toMatchObject({ ok: true });
    expect(stripe.customers.create).toHaveBeenCalledOnce();
    expect(await t.prisma.billingAccount.findUnique({ where: { ownerUserId: 'own' } })).toMatchObject({ stripeCustomerId: 'cus_test_1' });
    const params = (stripe.checkout.sessions.create.mock.calls[0] as unknown[])[0];
    expect(params).toMatchObject({
      mode: 'subscription',
      customer: 'cus_test_1',
      line_items: [{ price: 'price_m', quantity: 1 }],
      subscription_data: { metadata: { restaurantId: 'r1' } },
      success_url: 'https://app.test/billing?restaurant=r1&checkout=success',
    });
  });
});
