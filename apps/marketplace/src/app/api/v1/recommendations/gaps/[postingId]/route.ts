// Recommendations for one of the restaurant's open postings (T606): ranked workers, mode FILL_GAPS.
// Scope search:read; the owner/manager check (postings:write for the token's restaurant) is in the domain.
import { RankedWorkerDto } from '@mesero/contracts';
import { recommendForGap } from '../../../../../../domain/recommend/recommend';
import { db } from '../../../../../../lib/db';
import { occupancyChecker } from '../../../../../../lib/deps';
import { imagePolicy } from '../../../../../../lib/images';
import { respond, route } from '../../../../../../lib/http';

export const dynamic = 'force-dynamic';

export const GET = route<{ postingId: string }>(['search:read'], async ({ params, actor, auth }) => {
  const body = await recommendForGap(
    { prisma: db(), images: imagePolicy(), occupancy: occupancyChecker(actor.userId), now: () => new Date() },
    { ...actor, scopes: auth.scopes },
    params.postingId,
  );
  return respond(RankedWorkerDto.array(), { status: 200, body });
});
