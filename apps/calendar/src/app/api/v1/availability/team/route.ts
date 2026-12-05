// POST /api/v1/availability/team — the owner's board (T1600): shared availability and busy time of the listed
// people for one restaurant and range. A read, sent as POST because the list of people does not fit a query string.
import { TeamAvailabilityBody, TeamAvailabilityDto } from '@mesero/contracts';
import { availabilityDeps } from '../../../../../server/availability/deps';
import { teamAvailability } from '../../../../../server/availability/service';
import { parseInput } from '../../../../../server/errors';
import { readJson, requireRestaurant, respond, route } from '../../../../../lib/http';

export const dynamic = 'force-dynamic';

export const POST = route(['availability:read'], async ({ req, auth }) => {
  const body = parseInput(TeamAvailabilityBody, await readJson(req));
  requireRestaurant(auth, body.restaurantId);
  const result = await teamAvailability(availabilityDeps(), {
    restaurantId: body.restaurantId,
    userIds: body.userIds,
    from: new Date(body.startAt),
    to: new Date(body.endAt),
  });
  return respond(TeamAvailabilityDto, { status: 200, body: result });
});
