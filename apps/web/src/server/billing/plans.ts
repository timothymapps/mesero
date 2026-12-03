// Restaurant subscription tiers (T209). Server-side source of truth for price → seat limit.
// Seat limits decided 2026-12-03: Small 8, Medium 20, Large unlimited. Seats count ACTIVE non-owner members.

/** Stored in Subscription.seatLimit for unlimited tiers (Postgres int4 max). */
export const UNLIMITED_SEATS = 2_147_483_647;

export const TIERS = ['SMALL', 'MEDIUM', 'LARGE'] as const;
export type Tier = (typeof TIERS)[number];

export const TIER_SEATS: Record<Tier, number> = {
  SMALL: 8,
  MEDIUM: 20,
  LARGE: UNLIMITED_SEATS,
};

export interface PriceConfig {
  STRIPE_PRICE_ID_SMALL: string;
  STRIPE_PRICE_ID_MEDIUM: string;
  STRIPE_PRICE_ID_LARGE: string;
}

export function priceIdFor(tier: Tier, cfg: PriceConfig): string {
  return cfg[`STRIPE_PRICE_ID_${tier}`];
}

export function tierForPrice(priceId: string, cfg: PriceConfig): Tier | null {
  return TIERS.find((t) => priceIdFor(t, cfg) === priceId) ?? null;
}

/** Unknown prices grant no seats (fail closed). */
export function seatLimitForPrice(priceId: string, cfg: PriceConfig): number {
  const tier = tierForPrice(priceId, cfg);
  return tier ? TIER_SEATS[tier] : 0;
}
