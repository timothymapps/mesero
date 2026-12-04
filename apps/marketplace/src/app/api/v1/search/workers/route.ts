// Owner/manager worker search (T604). The token must carry the restaurant as tenant (requireRestaurant); the acting
// user is the token subject and is never in the results. Spec: docs/marketplace-search.md §1 and §6.
import { page, SearchWorkersQuery, WorkerCardDto } from '@mesero/contracts';
import { searchWorkers } from '../../../../../domain/search/search';
import { enforceRateLimit, userKey } from '../../../../../lib/rate-limit';
import { db } from '../../../../../lib/db';
import { queryOf, requireRestaurant, respond, route } from '../../../../../lib/http';
import { imagePolicy } from '../../../../../lib/images';
import { parseInput } from '../../../../../server/errors';

export const dynamic = 'force-dynamic';

const SEARCH_LIMIT_PER_MINUTE = 30;
const WINDOW_SECONDS = 60;

const SearchWorkersPage = page(WorkerCardDto);

export const GET = route(['search:read'], async ({ req, actor, auth }) => {
  const { restaurantId, ...filters } = parseInput(SearchWorkersQuery, queryOf(req));
  requireRestaurant(auth, restaurantId);
  const prisma = db();
  await enforceRateLimit(prisma, userKey('search', actor.userId, restaurantId), SEARCH_LIMIT_PER_MINUTE, WINDOW_SECONDS);
  const body = await searchWorkers(prisma, { restaurantId, actorUserId: actor.userId, query: filters, now: new Date(), images: imagePolicy() });
  return respond(SearchWorkersPage, { status: 200, body });
});
