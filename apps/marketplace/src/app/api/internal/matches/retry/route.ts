// Cron (T609): settles matches still RESERVING after a Workforce outage (same key = match id). CRON_SECRET.
import { hasCronSecret } from '@mesero/events';
import { retryReserving } from '../../../../../domain/offers/offers';
import { offerDeps } from '../../../../../lib/deps';
import { env } from '../../../../../lib/env';

export const dynamic = 'force-dynamic';

async function handle(req: Request): Promise<Response> {
  if (!hasCronSecret(req, env().CRON_SECRET)) return new Response(null, { status: 401 });
  return Response.json(await retryReserving(offerDeps()), { headers: { 'cache-control': 'no-store' } });
}

export const GET = handle;
export const POST = handle;
