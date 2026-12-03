// POST /api/v1/occupancy/reserve — hold a person's time for the caller's restaurant (T401).
import { ReservationDto, ReserveOccupancyBody } from '@mesero/contracts';
import { idempotencyKey, readJson, requireRestaurant, respond, route } from '../../../../../lib/http';
import { CalendarError, parseInput } from '../../../../../server/errors';
import { occupancyDeps } from '../../../../../server/occupancy/deps';
import { reserve } from '../../../../../server/occupancy/service';

export const dynamic = 'force-dynamic';

export const POST = route(['occupancy:reserve'], async ({ req, auth }) => {
  const body = parseInput(ReserveOccupancyBody, await readJson(req));
  requireRestaurant(auth, body.restaurantId);
  const key = idempotencyKey(req);
  if (!key) throw new CalendarError('VALIDATION', 'Idempotency-Key header required', { 'idempotency-key': 'required' });
  const { reservation, replayed } = await reserve(occupancyDeps(), { tenantId: body.restaurantId }, body, key);
  return respond(ReservationDto, { status: 201, body: reservation, replayed });
});
