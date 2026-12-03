import { AvailabilityQuery, AvailabilityWindowsDto } from '@mesero/contracts';
import { availabilityDeps } from '../../../../server/availability/deps';
import { availabilityWindows } from '../../../../server/availability/service';
import { parseInput } from '../../../../server/errors';
import { queryOf, requireRestaurant, respond, route } from '../../../../lib/http';

export const dynamic = 'force-dynamic';

export const GET = route(['availability:read'], async ({ req, auth }) => {
  const q = parseInput(AvailabilityQuery, queryOf(req));
  requireRestaurant(auth, q.restaurantId);
  const body = await availabilityWindows(availabilityDeps(), {
    userId: q.userId,
    restaurantId: q.restaurantId,
    from: new Date(q.from),
    to: new Date(q.to),
    freeOnly: q.freeOnly,
  });
  return respond(AvailabilityWindowsDto, { status: 200, body });
});
