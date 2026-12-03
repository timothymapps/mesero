// Scheduled (Vercel cron): expires and deletes stale invites. Authenticated with CRON_SECRET; fails closed.
import { hasCronSecret } from '@mesero/events';
import { db } from 'lib/db';
import { env } from 'lib/env';
import { purgeInvites } from '../../../../../server/hiring/service';

export const dynamic = 'force-dynamic';

export async function GET(req: Request): Promise<Response> {
  if (!hasCronSecret(req, env().CRON_SECRET)) {
    return Response.json({ type: 'about:blank', title: 'Unauthorized', status: 401 }, { status: 401 });
  }
  return Response.json(await purgeInvites(db()));
}
