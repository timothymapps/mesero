import { esPR } from '@mesero/ui/i18n';
import { BillingView } from 'components/billing/BillingView';
import type { CheckoutBanner, RestaurantBilling } from 'components/billing/types';
import { db } from 'lib/db';
import { env } from 'lib/env';
import { requireUser } from 'lib/session';
import { tierForPrice } from '../../../server/billing/plans';

export const metadata = { title: esPR.billing.title };

type BillingPageProps = { searchParams: Promise<{ checkout?: string }> };

function bannerFrom(value: string | undefined): CheckoutBanner {
  return value === 'success' || value === 'cancelled' ? value : null;
}

export default async function BillingPage({ searchParams }: BillingPageProps) {
  const { checkout } = await searchParams;
  const banner = bannerFrom(checkout);
  const cfg = env();

  // While subscriptions are off, nothing is queried and no checkout control is rendered.
  if (!cfg.SUBSCRIPTION_REQUIRED) {
    return <BillingView subscriptionRequired={false} checkout={banner} restaurants={[]} />;
  }

  const user = await requireUser();
  const owned = await db().membership.findMany({
    where: { userId: user.id, role: 'OWNER', status: 'ACTIVE' },
    orderBy: { createdAt: 'asc' },
    select: { restaurant: { select: { id: true, name: true } } },
  });
  const restaurantIds = owned.map((m) => m.restaurant.id);

  const subscriptions = restaurantIds.length
    ? await db().subscription.findMany({
        where: { restaurantId: { in: restaurantIds } },
        select: { restaurantId: true, priceId: true, status: true, seatLimit: true, currentPeriodEnd: true },
      })
    : [];
  // Seats used = ACTIVE non-owner memberships (same rule as the seat check in T209).
  const seatCounts = restaurantIds.length
    ? await db().membership.groupBy({
        by: ['restaurantId'],
        where: { restaurantId: { in: restaurantIds }, status: 'ACTIVE', role: { not: 'OWNER' } },
        _count: { _all: true },
      })
    : [];

  const subByRestaurant = new Map(subscriptions.map((s) => [s.restaurantId, s]));
  const seatsByRestaurant = new Map(seatCounts.map((c) => [c.restaurantId, c._count._all]));

  const restaurants: RestaurantBilling[] = owned.map(({ restaurant }) => {
    const sub = subByRestaurant.get(restaurant.id);
    return {
      id: restaurant.id,
      name: restaurant.name,
      tier: sub ? tierForPrice(sub.priceId, cfg) : null,
      status: sub?.status ?? null,
      currentPeriodEnd: sub?.currentPeriodEnd ?? null,
      seatsUsed: seatsByRestaurant.get(restaurant.id) ?? 0,
      seatLimit: sub ? sub.seatLimit : null,
    };
  });

  return <BillingView subscriptionRequired checkout={banner} restaurants={restaurants} />;
}
