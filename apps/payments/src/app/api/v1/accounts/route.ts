// Worker payout onboarding (T802). The acting user is the token's subject; no tenant is needed.
import { OnboardingDto } from '@mesero/contracts';
import { startOnboarding } from '../../../../domain/accounts/accounts';
import { paymentsDeps } from '../../../../lib/deps';
import { respond, route } from '../../../../lib/http';

export const dynamic = 'force-dynamic';

/** Creates (once) the worker's Express account and returns a fresh Stripe-hosted onboarding link. */
export const POST = route(['payments:write'], async ({ actor }) =>
  respond(OnboardingDto, { status: 200, body: await startOnboarding(paymentsDeps(), actor.userId) }),
);
