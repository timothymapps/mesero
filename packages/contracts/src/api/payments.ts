import { z } from 'zod';
import { Cents, Id, IsoDateTime, RateCents } from '../common';
import { PaymentStatus } from '../enums';

/** Stripe-hosted onboarding link. Only https links on stripe.com are valid: the web app redirects to it. */
export const OnboardingDto = z.object({
  onboardingUrl: z
    .string()
    .url()
    .refine((u) => {
      const url = new URL(u);
      return url.protocol === 'https:' && (url.hostname === 'stripe.com' || url.hostname.endsWith('.stripe.com'));
    }, 'must be an https link on stripe.com'),
});
export const AccountStatusDto = z.object({
  detailsSubmitted: z.boolean(),
  chargesEnabled: z.boolean(),
  payoutsEnabled: z.boolean(),
});
export const SetupIntentDto = z.object({ clientSecret: z.string().min(1) });
export const PaymentMethodDto = z.object({ brand: z.string(), last4: z.string().regex(/^\d{4}$/) }).nullable();

export const EarningsDto = z.object({
  items: z.array(
    z.object({
      matchId: Id,
      restaurantName: z.string(),
      payCents: Cents,
      status: PaymentStatus,
      paidAt: IsoDateTime.nullable(),
    }),
  ),
});
export const ChargesDto = z.object({
  items: z.array(
    z.object({
      matchId: Id,
      payCents: Cents,
      feeCents: Cents,
      totalChargeCents: Cents,
      status: PaymentStatus,
      createdAt: IsoDateTime,
    }),
  ),
});

export const ConfirmPaymentBody = z
  .object({
    confirmedMinutes: z.number().int().min(0).max(1440).optional(),
    adjustmentReason: z.string().trim().min(1).max(500).optional(),
  })
  .refine((v) => v.confirmedMinutes === undefined || v.adjustmentReason !== undefined, {
    path: ['adjustmentReason'],
    message: 'required when confirmedMinutes is given',
  });
export const DisputeBody = z.object({ reason: z.string().trim().min(1).max(1000) });

export const QuoteQuery = z.object({
  hourlyRateCents: z.coerce.number().pipe(RateCents),
  minutes: z.coerce.number().int().min(0).max(1440),
});
export const QuoteDto = z.object({
  payCents: Cents,
  feeCents: Cents,
  totalChargeCents: Cents,
  feeEnabled: z.boolean(),
});

export type AccountStatusDto = z.infer<typeof AccountStatusDto>;
export type EarningsDto = z.infer<typeof EarningsDto>;
export type ChargesDto = z.infer<typeof ChargesDto>;
export type QuoteDto = z.infer<typeof QuoteDto>;
