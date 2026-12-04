// Scheduled (every minute): sends due deliveries, retries with backoff. CRON_SECRET bearer; fails closed.
import { hasCronSecret } from '@mesero/events';
import { sendDue } from '../../../../../domain/notify';
import { notifyDeps } from '../../../../../lib/deps';
import { env } from '../../../../../lib/env';

export const dynamic = 'force-dynamic';

async function handle(req: Request): Promise<Response> {
  if (!hasCronSecret(req, env().CRON_SECRET)) return new Response(null, { status: 401 });
  const summary = await sendDue(notifyDeps());
  return Response.json(summary, { headers: { 'cache-control': 'no-store' } });
}

export const GET = handle;
export const POST = handle;
