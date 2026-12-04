'use server';
// Worker payout onboarding (T802). The actor is the session user, never a form field. On success the browser is
// redirected to Stripe's hosted onboarding (the contract guarantees an https link on stripe.com). A failure returns
// a code only; neither the service's nor Stripe's text is shown.
import { redirect } from 'next/navigation';
import { requireUser } from 'lib/session';
import { payments, workerContext } from 'server/clients';

export type PayoutActionResult = { ok: false; code: 'UNAVAILABLE' } | null;

export async function startOnboardingAction(_prev: PayoutActionResult, _formData: FormData): Promise<PayoutActionResult> {
  const user = await requireUser();
  let onboardingUrl: string;
  try {
    ({ onboardingUrl } = await payments().startOnboarding(workerContext(user.id)));
  } catch {
    return { ok: false, code: 'UNAVAILABLE' };
  }
  redirect(onboardingUrl);
}
