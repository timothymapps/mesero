// GET /payment-methods (T804): { brand, last4 } of the restaurant's default card, or null. Tenant + payments:read.
import { PaymentMethodDto } from '@mesero/contracts';
import { defaultCard } from '../../../../domain/payments/methods';
import { paymentFlowDeps } from '../../../../lib/deps';
import { respond, route } from '../../../../lib/http';

export const dynamic = 'force-dynamic';

export const GET = route(['payments:read'], async ({ actor, auth }) =>
  respond(PaymentMethodDto, { status: 200, body: await defaultCard(paymentFlowDeps(), { ...actor, scopes: auth.scopes }) }),
);
