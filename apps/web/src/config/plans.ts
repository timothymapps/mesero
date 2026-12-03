// Display data for the pricing cards on /billing. Text lives in esPR.billing; this file only holds keys.
// Seat limits are enforced server-side (server/billing/plans.ts TIER_SEATS); keep the seat copy in sync with it.
import type { Tier } from '../server/billing/plans';

export const FEATURE_KEYS = ['calendar', 'invites', 'gigs', 'tips'] as const;
export type FeatureKey = (typeof FEATURE_KEYS)[number];

export interface PlanDisplay {
  tier: Tier;
  /** Key into esPR.billing.tierNames. */
  nameKey: Tier;
  /** Display-only monthly price. null means "not decided yet" and renders esPR.billing.priceTbd. */
  priceMonthlyDisplay: string | null;
  /** Key into esPR.billing.seats. */
  seatsLabelKey: Tier;
  /** Keys into esPR.billing.features. */
  featureKeys: FeatureKey[];
}

const ALL_FEATURES: FeatureKey[] = [...FEATURE_KEYS];

export const PLANS: PlanDisplay[] = [
  { tier: 'SMALL', nameKey: 'SMALL', priceMonthlyDisplay: '$15/mes', seatsLabelKey: 'SMALL', featureKeys: ALL_FEATURES },
  { tier: 'MEDIUM', nameKey: 'MEDIUM', priceMonthlyDisplay: '$20/mes', seatsLabelKey: 'MEDIUM', featureKeys: ALL_FEATURES },
  { tier: 'LARGE', nameKey: 'LARGE', priceMonthlyDisplay: null, seatsLabelKey: 'LARGE', featureKeys: ALL_FEATURES },
];
