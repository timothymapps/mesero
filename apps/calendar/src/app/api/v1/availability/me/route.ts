import { MyAvailabilityDto, PutAvailabilityBody } from '@mesero/contracts';
import { availabilityDeps } from '../../../../../server/availability/deps';
import { getMyAvailability, replaceMyRules } from '../../../../../server/availability/service';
import { parseInput } from '../../../../../server/errors';
import { readJson, respond, route } from '../../../../../lib/http';

export const dynamic = 'force-dynamic';

export const GET = route(['availability:read'], async ({ actor }) => {
  const body = await getMyAvailability(availabilityDeps().prisma, actor.userId);
  return respond(MyAvailabilityDto, { status: 200, body });
});

export const PUT = route(['availability:write'], async ({ req, actor }) => {
  const input = parseInput(PutAvailabilityBody, await readJson(req));
  const body = await replaceMyRules(availabilityDeps(), actor.userId, input);
  return respond(MyAvailabilityDto, { status: 200, body });
});
