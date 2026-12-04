// Cron (T609): pending offers past expiresAt → EXPIRED; past OPEN postings → EXPIRED. CRON_SECRET; fails closed.
import { hasCronSecret } from '@mesero/events';
import { expireOffers } from '../../../../../domain/offers/offers';
import { expirePostings } from '../../../../../domain/postings/postings';
import { db } from '../../../../../lib/db';
import { env } from '../../../../../lib/env';

export const dynamic = 'force-dynamic';

async function handle(req: Request): Promise<Response> {
  if (!hasCronSecret(req, env().CRON_SECRET)) return new Response(null, { status: 401 });
  const now = new Date();
  const offers = await expireOffers(db(), now);
  const postings = await expirePostings(db(), now);
  return Response.json({ offers, postings }, { headers: { 'cache-control': 'no-store' } });
}

export const GET = handle;
export const POST = handle;
