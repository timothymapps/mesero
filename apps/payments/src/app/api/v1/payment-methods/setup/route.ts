// POST /payment-methods/setup (T804): the restaurant's Stripe SetupIntent → { clientSecret } for Stripe Elements.
// Tenant token + payments:write. Test keys only until G6 (stripeClient refuses live keys).
import { SetupIntentDto } from '@mesero/contracts';
import { startSetup } from '../../../../../domain/payments/methods';
import { paymentFlowDeps } from '../../../../../lib/deps';
import { respond, route } from '../../../../../lib/http';

export const dynamic = 'force-dynamic';

export const POST = route(['payments:write'], async ({ actor, auth }) =>
  respond(SetupIntentDto, { status: 200, body: await startSetup(paymentFlowDeps(), { ...actor, scopes: auth.scopes }) }),
);
