// May the token's restaurant see this worker's card (T1104)? Used by web before serving an uploaded worker photo.
// Owner/manager only (`search:read`), and the token's tenant must be the restaurant asked about.
import { Id, WorkerVisibilityDto, WorkerVisibilityQuery } from '@mesero/contracts';
import { canRestaurantSeeWorker } from '../../../../../../domain/profile/visibility';
import { db } from '../../../../../../lib/db';
import { queryOf, requireRestaurant, respond, route } from '../../../../../../lib/http';
import { parseInput } from '../../../../../../server/errors';

export const dynamic = 'force-dynamic';

export const GET = route<{ userId: string }>(['search:read'], async ({ req, params, auth }) => {
  const { restaurantId } = parseInput(WorkerVisibilityQuery, queryOf(req));
  const workerUserId = parseInput(Id, params.userId);
  requireRestaurant(auth, restaurantId);
  const visible = await canRestaurantSeeWorker(db(), restaurantId, workerUserId);
  return respond(WorkerVisibilityDto, { status: 200, body: { visible } });
});
