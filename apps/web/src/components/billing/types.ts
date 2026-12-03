import type { Tier } from '../../server/billing/plans';

/** Pre-loaded billing state for one restaurant the viewer owns. Built by the /billing page. */
export interface RestaurantBilling {
  id: string;
  name: string;
  /** null when there is no subscription or its priceId is not one of the configured tiers. */
  tier: Tier | null;
  /** Stripe subscription status string. null when there is no subscription. */
  status: string | null;
  currentPeriodEnd: Date | null;
  seatsUsed: number;
  /** null when there is no subscription. UNLIMITED_SEATS is rendered as "ilimitados". */
  seatLimit: number | null;
}

export type CheckoutBanner = 'success' | 'cancelled' | null;
