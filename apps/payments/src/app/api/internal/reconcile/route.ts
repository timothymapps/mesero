// Cron (T803, daily): finishes half-done charges/transfers/fees and compares amounts with Stripe. CRON_SECRET.
import { hasCronSecret } from '@mesero/events';
import { reconcile } from '../../../../domain/payments/payments';
import { paymentFlowDeps } from '../../../../lib/deps';
import { env } from '../../../../lib/env';
import { toProblem } from '../../../../lib/http';

export const dynamic = 'force-dynamic';

async function handle(req: Request): Promise<Response> {
  if (!hasCronSecret(req, env().CRON_SECRET)) return new Response(null, { status: 401 });
  try {
    return Response.json(await reconcile(paymentFlowDeps()), { headers: { 'cache-control': 'no-store' } });
  } catch (e) {
    return toProblem(e);
  }
}

export const GET = handle;
export const POST = handle;
