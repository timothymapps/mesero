import { describe, expect, it } from 'vitest';
import { esPR } from '@mesero/ui/i18n';
import { TIER_SEATS, UNLIMITED_SEATS } from '../server/billing/plans';
import { PLANS } from './plans';

describe('PLANS display config', () => {
  it('lists the three tiers in order with keys that resolve in esPR', () => {
    expect(PLANS.map((p) => p.tier)).toEqual(['SMALL', 'MEDIUM', 'LARGE']);
    for (const plan of PLANS) {
      expect(esPR.billing.tierNames[plan.nameKey]).toBeTruthy();
      expect(esPR.billing.seats[plan.seatsLabelKey]).toBeTruthy();
      for (const key of plan.featureKeys) {
        expect(esPR.billing.features[key]).toBeTruthy();
      }
    }
  });

  it('seat text matches the server seat limits (8, 20, unlimited)', () => {
    expect(TIER_SEATS.SMALL).toBe(8);
    expect(TIER_SEATS.MEDIUM).toBe(20);
    expect(TIER_SEATS.LARGE).toBe(UNLIMITED_SEATS);

    expect(esPR.billing.seats.SMALL).toBe('Hasta 8 empleados');
    expect(esPR.billing.seats.MEDIUM).toBe('Hasta 20 empleados');
    expect(esPR.billing.seats.LARGE).toBe('Empleados ilimitados');
  });

  it('shows display prices for SMALL and MEDIUM and leaves LARGE to be confirmed', () => {
    expect(PLANS.find((p) => p.tier === 'SMALL')?.priceMonthlyDisplay).toBe('$15/mes');
    expect(PLANS.find((p) => p.tier === 'MEDIUM')?.priceMonthlyDisplay).toBe('$20/mes');
    expect(PLANS.find((p) => p.tier === 'LARGE')?.priceMonthlyDisplay).toBeNull();
  });
});
