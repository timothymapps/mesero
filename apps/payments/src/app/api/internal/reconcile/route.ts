// Cron (T803/T805, daily): finishes half-done charges/transfers/fees, compares amounts with Stripe and every
// recent payment's ledger with its state; mismatches raise payments.alert.raised. CRON_SECRET.
import { hasCronSecret } from '@mesero/events';
import { auditLedgers } from '../../../../domain/payments/disputes';
import { reconcile } from '../../../../domain/payments/payments';
import { paymentFlowDeps } from '../../../../lib/deps';
import { env } from '../../../../lib/env';
import { toProblem } from '../../../../lib/http';

export const dynamic = 'force-dynamic';

async function handle(req: Request): Promise<Response> {
  if (!hasCronSecret(req, env().CRON_SECRET)) return new Response(null, { status: 401 });
  try {
    const deps = paymentFlowDeps();
    const summary = await reconcile(deps);
    const ledgerMismatches = await auditLedgers(deps);
    return Response.json({ ...summary, ledgerMismatches }, { headers: { 'cache-control': 'no-store' } });
  } catch (e) {
    return toProblem(e);
  }
}

export const GET = handle;
export const POST = handle;
