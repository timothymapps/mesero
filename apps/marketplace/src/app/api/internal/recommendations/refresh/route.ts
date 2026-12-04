// Nightly cron (T606): recomputes the FILL_GAPS cache for open postings. CRON_SECRET; fails closed without it.
import { hasCronSecret } from '@mesero/events';
import { refreshRecommendations } from '../../../../../domain/recommend/recommend';
import { db } from '../../../../../lib/db';
import { occupancyChecker } from '../../../../../lib/deps';
import { imagePolicy } from '../../../../../lib/images';
import { env } from '../../../../../lib/env';

export const dynamic = 'force-dynamic';

async function handle(req: Request): Promise<Response> {
  if (!hasCronSecret(req, env().CRON_SECRET)) return new Response(null, { status: 401 });
  const result = await refreshRecommendations({ prisma: db(), images: imagePolicy(), occupancy: occupancyChecker('system'), now: () => new Date() });
  return Response.json(result, { headers: { 'cache-control': 'no-store' } });
}

export const GET = handle;
export const POST = handle;
