// Cron (T803, every 15 min): undisputed payments past autoConfirmAt are confirmed with the restaurant's proposed
// hours and charged (P2). CRON_SECRET; fails closed.
import { hasCronSecret } from '@mesero/events';
import { autoConfirm } from '../../../../../domain/payments/payments';
import { paymentFlowDeps } from '../../../../../lib/deps';
import { env } from '../../../../../lib/env';
import { toProblem } from '../../../../../lib/http';

export const dynamic = 'force-dynamic';

async function handle(req: Request): Promise<Response> {
  if (!hasCronSecret(req, env().CRON_SECRET)) return new Response(null, { status: 401 });
  try {
    return Response.json(await autoConfirm(paymentFlowDeps()), { headers: { 'cache-control': 'no-store' } });
  } catch (e) {
    return toProblem(e);
  }
}

export const GET = handle;
export const POST = handle;
