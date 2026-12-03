import { MyHoursDto } from '@mesero/contracts';
import { availabilityDeps } from '../../../../../server/availability/deps';
import { weeklyHours } from '../../../../../server/hours/hours';
import { queryOf, respond, route } from '../../../../../lib/http';

export const dynamic = 'force-dynamic';

export const GET = route(['availability:read'], async ({ req, actor }) => {
  const body = await weeklyHours(availabilityDeps().prisma, actor.userId, queryOf(req).weekStart);
  return respond(MyHoursDto, { status: 200, body });
});
