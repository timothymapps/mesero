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

/** The worker's payments, newest shift first (T804): rate, hours and status per shift. Tips are not here. */
export const EarningsDto = z.object({
  items: z.array(
    z.object({
      matchId: Id,
      restaurantName: z.string(),
      hourlyRateCents: RateCents,
      minutes: z.number().int().min(0).max(1440),
      payCents: Cents.nullable(),
      status: PaymentStatus,
      shiftEndAt: IsoDateTime,
      paidAt: IsoDateTime.nullable(),
    }),
  ),
});
/**
 * The restaurant's payments, newest shift first (T804). Amounts are null until confirmed. `feeEnabled` false means
 * the UI shows no fee line at all (E26).
 */
export const ChargesDto = z.object({
  feeEnabled: z.boolean(),
  items: z.array(
    z.object({
      matchId: Id,
      workerUserId: Id,
      hourlyRateCents: RateCents,
      scheduledMinutes: z.number().int().min(0).max(1440),
      proposedMinutes: z.number().int().min(0).max(1440).nullable(),
      confirmedMinutes: z.number().int().min(0).max(1440).nullable(),
      payCents: Cents.nullable(),
      feeCents: Cents.nullable(),
      totalChargeCents: Cents.nullable(),
      status: PaymentStatus,
      failureCode: z.string().max(100).nullable(),
      shiftEndAt: IsoDateTime,
      autoConfirmAt: IsoDateTime.nullable(),
      confirmedAt: IsoDateTime.nullable(),
      disputed: z.boolean(),
      /** Pago automático (T1105): the payment was created under an auto-pay setting that charged it. */
      autoPaid: z.boolean().default(false),
    }),
  ),
});
export const EarningsQuery = z.object({ from: IsoDateTime.optional(), to: IsoDateTime.optional() });
export const ChargesQuery = z.object({ restaurantId: Id });

export const ConfirmPaymentBody = z
  .object({
    confirmedMinutes: z.number().int().min(0).max(1440).optional(),
    adjustmentReason: z.string().trim().min(1).max(500).optional(),
  })
  .refine((v) => v.confirmedMinutes === undefined || v.adjustmentReason !== undefined, {
    path: ['adjustmentReason'],
    message: 'required when confirmedMinutes is given',
  });
/** One payment as the restaurant sees it after confirming (T803). failureCode is Stripe's decline code or ours. */
export const PaymentDto = z.object({
  matchId: Id,
  status: PaymentStatus,
  hourlyRateCents: RateCents,
  scheduledMinutes: z.number().int().min(0).max(1440),
  confirmedMinutes: z.number().int().min(0).max(1440).nullable(),
  payCents: Cents.nullable(),
  feeCents: Cents.nullable(),
  totalChargeCents: Cents.nullable(),
  failureCode: z.string().max(100).nullable(),
  confirmedAt: IsoDateTime.nullable(),
});
export type PaymentDto = z.infer<typeof PaymentDto>;

/** Pago automático (T1105): OFF (default), every worker, or only the workers listed in the setting. */
export const AutoPayMode = z.enum(['OFF', 'ALL', 'SELECTED']);
/**
 * The restaurant's automatic-payment setting (T1105). workerUserIds is set only under SELECTED. updatedAt is null
 * while no setting was ever saved (OFF). hasPaymentMethod tells the owner whether ALL/SELECTED can be enabled.
 */
export const AutoPaySettingDto = z.object({
  mode: AutoPayMode,
  workerUserIds: z.array(Id).max(500),
  hasPaymentMethod: z.boolean(),
  updatedAt: IsoDateTime.nullable(),
});
/** SELECTED needs 1–500 workers; OFF and ALL take no list at all. */
export const PutAutoPayBody = z
  .object({
    mode: AutoPayMode,
    workerUserIds: z.array(Id).min(1).max(500).optional(),
  })
  .superRefine((v, ctx) => {
    if (v.mode === 'SELECTED' && v.workerUserIds === undefined) {
      ctx.addIssue({ code: 'custom', path: ['workerUserIds'], message: 'required when mode is SELECTED' });
    }
    if (v.mode !== 'SELECTED' && v.workerUserIds !== undefined) {
      ctx.addIssue({ code: 'custom', path: ['workerUserIds'], message: 'only allowed when mode is SELECTED' });
    }
  });
export type AutoPayMode = z.infer<typeof AutoPayMode>;
export type AutoPaySettingDto = z.infer<typeof AutoPaySettingDto>;
export type PutAutoPayBody = z.infer<typeof PutAutoPayBody>;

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
