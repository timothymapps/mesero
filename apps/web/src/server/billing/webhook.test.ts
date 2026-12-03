import type Stripe from 'stripe';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CORE_TEST_DB_URL, createCoreTestDb, type CoreTestDb } from '../../test/core-test-db';
import { hasEntitlement } from './entitlements';
import { UNLIMITED_SEATS, seatLimitForPrice, tierForPrice } from './plans';
import { handleStripeEvent, subscriptionIdOf, type StripeLike } from './webhook';

const PRICES = { STRIPE_PRICE_ID_SMALL: 'price_s', STRIPE_PRICE_ID_MEDIUM: 'price_m', STRIPE_PRICE_ID_LARGE: 'price_l' };

describe('plans', () => {
  it('maps prices to seat limits (Small 8, Medium 20, Large unlimited, unknown 0)', () => {
    expect(seatLimitForPrice('price_s', PRICES)).toBe(8);
    expect(seatLimitForPrice('price_m', PRICES)).toBe(20);
    expect(seatLimitForPrice('price_l', PRICES)).toBe(UNLIMITED_SEATS);
    expect(seatLimitForPrice('price_other', PRICES)).toBe(0);
    expect(tierForPrice('price_m', PRICES)).toBe('MEDIUM');
  });
});

// --- fixtures -------------------------------------------------------------------------------------------
let seq = 0;
const evt = (type: string, object: Record<string, unknown>): Stripe.Event =>
  ({ id: `evt_${++seq}`, object: 'event', type, created: 1_800_000_000 + seq, data: { object } }) as unknown as Stripe.Event;

function sub(id: string, restaurantId: string | undefined, status: Stripe.Subscription.Status, price = 'price_s') {
  return {
    id,
    object: 'subscription',
    status,
    metadata: restaurantId ? { restaurantId } : {},
    items: { data: [{ price: { id: price }, current_period_end: 1_900_000_000 }] },
  } as unknown as Stripe.Subscription;
}

class FakeStripe implements StripeLike {
  state = new Map<string, Stripe.Subscription>();
  calls = 0;
  subscriptions = {
    retrieve: async (id: string) => {
      this.calls++;
      const s = this.state.get(id);
      if (!s) throw new Error(`no such subscription ${id}`);
      return s;
    },
  };
}

const run = CORE_TEST_DB_URL ? describe : describe.skip;

run('stripe webhook handling (real Postgres)', () => {
  let t: CoreTestDb;
  let stripe: FakeStripe;
  let r: string;
  let n = 0;
  beforeAll(async () => {
    t = await createCoreTestDb();
  });
  afterAll(async () => {
    await t?.close();
  });
  beforeEach(async () => {
    stripe = new FakeStripe();
    r = `r-${++n}`;
    await t.prisma.restaurant.create({ data: { id: r, name: r, slug: r, townCode: 'BAYAMON' } });
  });
  const S = (name: string) => `${name}_${r}`;
  const handle = (e: Stripe.Event) => handleStripeEvent(t.prisma, stripe, e, PRICES);
  const row = () => t.prisma.subscription.findUnique({ where: { restaurantId: r } });

  it('checkout.session.completed creates the subscription row from the fetched subscription', async () => {
    stripe.state.set(S('sub_1'), sub(S('sub_1'), r, 'active', 'price_m'));
    const e = evt('checkout.session.completed', { id: 'cs_1', mode: 'subscription', subscription: S('sub_1') });
    expect(await handle(e)).toBe('processed');
    expect(await row()).toMatchObject({ stripeSubscriptionId: S('sub_1'), status: 'active', priceId: 'price_m', seatLimit: 20 });
    expect((await row())!.currentPeriodEnd!.getTime()).toBe(1_900_000_000_000);
  });

  it('E13_duplicate_webhook_is_ignored_without_refetching', async () => {
    stripe.state.set(S('sub_1'), sub(S('sub_1'), r, 'active'));
    const e = evt('customer.subscription.updated', sub(S('sub_1'), r, 'active') as unknown as Record<string, unknown>);
    expect(await handle(e)).toBe('processed');
    stripe.state.set(S('sub_1'), sub(S('sub_1'), r, 'canceled'));
    expect(await handle(e)).toBe('duplicate');
    expect(stripe.calls).toBe(1);
    expect((await row())!.status).toBe('active');
    expect(await t.prisma.stripeEvent.count({ where: { id: e.id } })).toBe(1);
  });

  it('E13_concurrent_duplicate_deliveries_process_once', async () => {
    stripe.state.set(S('sub_1'), sub(S('sub_1'), r, 'active'));
    const e = evt('customer.subscription.created', sub(S('sub_1'), r, 'active') as unknown as Record<string, unknown>);
    const out = await Promise.all([handle(e), handle(e), handle(e)]);
    expect(out.filter((o) => o === 'processed')).toHaveLength(1);
    expect(out.filter((o) => o === 'duplicate')).toHaveLength(2);
  });

  it('E13_out_of_order_stale_update_does_not_regress', async () => {
    // Stripe's current truth is active; a stale past_due update arrives after the newer one.
    stripe.state.set(S('sub_1'), sub(S('sub_1'), r, 'active'));
    const newer = evt('customer.subscription.updated', sub(S('sub_1'), r, 'active') as unknown as Record<string, unknown>);
    const older = evt('customer.subscription.updated', sub(S('sub_1'), r, 'past_due') as unknown as Record<string, unknown>);
    await handle(newer);
    await handle(older);
    expect((await row())!.status).toBe('active');
  });

  it('E14_cancel_changes_only_the_subscription: owner stays owner, members remain, features gated when flag on', async () => {
    await t.prisma.user.createMany({
      data: [
        { id: `${r}-own`, name: 'o', email: `${r}o@t.invalid` },
        { id: `${r}-w`, name: 'w', email: `${r}w@t.invalid` },
      ],
    });
    await t.prisma.membership.createMany({
      data: [
        { userId: `${r}-own`, restaurantId: r, role: 'OWNER', status: 'ACTIVE' },
        { userId: `${r}-w`, restaurantId: r, role: 'STAFF', status: 'ACTIVE' },
      ],
    });
    stripe.state.set(S('sub_1'), sub(S('sub_1'), r, 'active'));
    await handle(evt('customer.subscription.created', { id: S('sub_1') }));
    expect(await hasEntitlement(t.prisma, r, 'hiring', { subscriptionRequired: true })).toBe(true);

    stripe.state.set(S('sub_1'), sub(S('sub_1'), r, 'canceled'));
    expect(await handle(evt('customer.subscription.deleted', { id: S('sub_1') }))).toBe('processed');
    expect((await row())!.status).toBe('canceled');
    const ms = await t.prisma.membership.findMany({ where: { restaurantId: r }, orderBy: { role: 'asc' } });
    expect(ms.map((m) => [m.role, m.status])).toEqual([
      ['OWNER', 'ACTIVE'],
      ['STAFF', 'ACTIVE'],
    ]);
    expect(await hasEntitlement(t.prisma, r, 'hiring', { subscriptionRequired: true })).toBe(false);
    expect(await hasEntitlement(t.prisma, r, 'hiring', { subscriptionRequired: false })).toBe(true);
  });

  it('invoice.payment_failed syncs via parent.subscription_details (and legacy invoice.subscription)', async () => {
    stripe.state.set(S('sub_1'), sub(S('sub_1'), r, 'past_due'));
    const e = evt('invoice.payment_failed', { id: 'in_1', parent: { subscription_details: { subscription: S('sub_1') } } });
    expect(subscriptionIdOf(e)).toBe(S('sub_1'));
    expect(await handle(e)).toBe('processed');
    expect((await row())!.status).toBe('past_due');
    expect(subscriptionIdOf(evt('invoice.paid', { id: 'in_2', parent: null, subscription: 'sub_9' }))).toBe('sub_9');
  });

  it('an old subscription being deleted does not overwrite a newer entitled one', async () => {
    stripe.state.set(S('sub_new'), sub(S('sub_new'), r, 'active', 'price_l'));
    stripe.state.set(S('sub_old'), sub(S('sub_old'), r, 'canceled'));
    await handle(evt('customer.subscription.created', { id: S('sub_new') }));
    expect(await handle(evt('customer.subscription.deleted', { id: S('sub_old') }))).toBe('ignored');
    expect(await row()).toMatchObject({ stripeSubscriptionId: S('sub_new'), status: 'active', seatLimit: UNLIMITED_SEATS });
  });

  it('missing metadata, unknown restaurant, non-subscription checkout → ignored but recorded', async () => {
    stripe.state.set(S('sub_x'), sub(S('sub_x'), undefined, 'active'));
    stripe.state.set(S('sub_y'), sub(S('sub_y'), 'no-such-restaurant', 'active'));
    for (const e of [
      evt('customer.subscription.updated', { id: S('sub_x') }),
      evt('customer.subscription.updated', { id: S('sub_y') }),
      evt('checkout.session.completed', { id: 'cs_p', mode: 'payment', subscription: null }),
    ]) {
      expect(await handle(e)).toBe('ignored');
      expect(await t.prisma.stripeEvent.count({ where: { id: e.id } })).toBe(1);
    }
    expect(await row()).toBeNull();
  });

  it('a subscription id already bound to another restaurant is ignored (recorded), not swallowed as duplicate', async () => {
    stripe.state.set(S('sub_1'), sub(S('sub_1'), r, 'active'));
    await handle(evt('customer.subscription.created', { id: S('sub_1') }));
    const other = `${r}-b`;
    await t.prisma.restaurant.create({ data: { id: other, name: other, slug: other, townCode: 'BAYAMON' } });
    stripe.state.set(S('sub_1'), sub(S('sub_1'), other, 'active'));
    const e = evt('customer.subscription.updated', { id: S('sub_1') });
    expect(await handle(e)).toBe('ignored');
    expect(await t.prisma.stripeEvent.count({ where: { id: e.id } })).toBe(1);
    expect(await t.prisma.subscription.findUnique({ where: { restaurantId: other } })).toBeNull();
  });

  it('unhandled event types are ignored and not recorded', async () => {
    const e = evt('customer.created', { id: 'cus_1' });
    expect(await handle(e)).toBe('ignored');
    expect(await t.prisma.stripeEvent.count({ where: { id: e.id } })).toBe(0);
  });
});
