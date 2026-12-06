// POST /api/v1/time-off/{id}/cancel (T1505): the requester withdraws their own pending request.
import { TimeOffDto } from '@mesero/contracts';
import { shiftDeps } from '../../../../../../lib/deps';
import { respond, route } from '../../../../../../lib/http';
import { cancelTimeOff } from '../../../../../../server/time-off/time-off';

export const dynamic = 'force-dynamic';

export const POST = route<{ id: string }>(['shifts:read'], async ({ params, actor }) => {
  const result = await cancelTimeOff(shiftDeps(actor).prisma, actor, params.id);
  return respond(TimeOffDto, result);
});
