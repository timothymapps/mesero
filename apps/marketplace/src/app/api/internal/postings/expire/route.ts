// Cron (T607): OPEN postings whose start has passed become EXPIRED. CRON_SECRET bearer; fails closed.
import { hasCronSecret } from '@mesero/events';
import { expirePostings } from '../../../../../domain/postings/postings';
import { db } from '../../../../../lib/db';
import { env } from '../../../../../lib/env';

export const dynamic = 'force-dynamic';

async function handle(req: Request): Promise<Response> {
  if (!hasCronSecret(req, env().CRON_SECRET)) return new Response(null, { status: 401 });
  const expired = await expirePostings(db(), new Date());
  return Response.json({ expired }, { headers: { 'cache-control': 'no-store' } });
}

export const GET = handle;
export const POST = handle;
