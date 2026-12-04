// Recommendations for the caller (T606): ranked open postings, mode PREFERENCES. User-level (no tenant).
import { RankedPostingDto } from '@mesero/contracts';
import { recommendForMe } from '../../../../../domain/recommend/recommend';
import { db } from '../../../../../lib/db';
import { occupancyChecker } from '../../../../../lib/deps';
import { imagePolicy } from '../../../../../lib/images';
import { respond, route } from '../../../../../lib/http';

export const dynamic = 'force-dynamic';

export const GET = route(['profile:read'], async ({ actor, auth }) => {
  const body = await recommendForMe(
    { prisma: db(), images: imagePolicy(), occupancy: occupancyChecker(actor.userId), now: () => new Date() },
    { ...actor, scopes: auth.scopes },
  );
  return respond(RankedPostingDto.array(), { status: 200, body });
});
