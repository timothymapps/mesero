// Scheduled: purges expired reservations (T401). CRON_SECRET bearer; fails closed.
import { hasCronSecret } from '@mesero/events';
import { env } from '../../../../../lib/env';
import { problemResponse } from '../../../../../lib/http';
import { occupancyDeps } from '../../../../../server/occupancy/deps';
import { expireReservations } from '../../../../../server/occupancy/service';

export const dynamic = 'force-dynamic';

async function handler(req: Request): Promise<Response> {
  if (!hasCronSecret(req, env().CRON_SECRET)) return problemResponse(401, 'UNAUTHENTICATED');
  return Response.json({ purged: await expireReservations(occupancyDeps()) }, { headers: { 'cache-control': 'no-store' } });
}

export const GET = handler;
export const POST = handler;
