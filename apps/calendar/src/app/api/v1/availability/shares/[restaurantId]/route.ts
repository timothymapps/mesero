import { Uuid } from '@mesero/contracts';
import { availabilityDeps } from '../../../../../../server/availability/deps';
import { shareAvailability, unshareAvailability } from '../../../../../../server/availability/service';
import { parseInput } from '../../../../../../server/errors';
import { route } from '../../../../../../lib/http';

export const dynamic = 'force-dynamic';

interface Params {
  restaurantId: string;
}

const noContent = () => new Response(null, { status: 204, headers: { 'cache-control': 'no-store' } });

export const PUT = route<Params>(['availability:write'], async ({ params, actor }) => {
  const restaurantId = parseInput(Uuid, params.restaurantId);
  await shareAvailability(availabilityDeps(), actor.userId, restaurantId);
  return noContent();
});

export const DELETE = route<Params>(['availability:write'], async ({ params, actor }) => {
  const restaurantId = parseInput(Uuid, params.restaurantId);
  await unshareAvailability(availabilityDeps(), actor.userId, restaurantId);
  return noContent();
});
