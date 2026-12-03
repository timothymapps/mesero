import { TimeOffDto } from '@mesero/contracts';
import { shiftDeps } from '../../../../../../lib/deps';
import { readJson, respond, route } from '../../../../../../lib/http';
import { decideTimeOff } from '../../../../../../server/time-off/time-off';

export const dynamic = 'force-dynamic';

export const POST = route<{ id: string }>(['shifts:write'], async ({ req, params, actor }) => {
  const input = await readJson(req);
  const result = await decideTimeOff(shiftDeps(actor).prisma, actor, params.id, input);
  return respond(TimeOffDto, result);
});
