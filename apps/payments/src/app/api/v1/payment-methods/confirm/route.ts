// POST /payment-methods/confirm { setupIntentId } (T804): the browser reports a completed setup so the card is saved
// without waiting for the webhook. Re-read from Stripe; the intent must belong to this restaurant's customer.
import { confirmSetup } from '../../../../../domain/payments/methods';
import { paymentFlowDeps } from '../../../../../lib/deps';
import { readJson, route } from '../../../../../lib/http';

export const dynamic = 'force-dynamic';

export const POST = route(['payments:write'], async ({ req, actor, auth }) => {
  const body = (await readJson(req)) as { setupIntentId?: unknown } | null;
  const outcome = await confirmSetup(paymentFlowDeps(), { ...actor, scopes: auth.scopes }, body?.setupIntentId);
  return Response.json({ saved: outcome === 'saved' }, { headers: { 'cache-control': 'no-store' } });
});
