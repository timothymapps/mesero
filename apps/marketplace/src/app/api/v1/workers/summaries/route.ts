// Team profiles (T1705): the worker summaries for a restaurant's own members, for the owner's Equipo page. POST so the
// id list travels in the body. Owner/manager only (`search:read`); the token's tenant must be the restaurant.
// Marketplace cannot see memberships: Core sends the member ids, and only ids with a worker profile come back.
// Same WorkerSummaryDto as the offers and matches views: name, photo, positions, rating, bio. Never a phone.
import { WorkerSummariesBody, WorkerSummariesDto } from '@mesero/contracts';
import { workerSummaries } from '../../../../../domain/profile/profile';
import { db } from '../../../../../lib/db';
import { readJson, requireRestaurant, respond, route } from '../../../../../lib/http';
import { imagePolicy } from '../../../../../lib/images';
import { parseInput } from '../../../../../server/errors';

export const dynamic = 'force-dynamic';

export const POST = route(['search:read'], async ({ req, auth }) => {
  const { restaurantId, userIds } = parseInput(WorkerSummariesBody, await readJson(req));
  requireRestaurant(auth, restaurantId);
  const summaries = await workerSummaries(db(), userIds, imagePolicy());
  // In the order asked for, each id once; ids without a profile are left out.
  const body = [...new Set(userIds)].flatMap((id) => summaries.get(id) ?? []);
  return respond(WorkerSummariesDto, { status: 200, body });
});
