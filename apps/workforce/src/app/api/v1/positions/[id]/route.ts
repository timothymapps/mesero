import { PositionDto } from '@mesero/contracts';
import { shiftDeps } from '../../../../../lib/deps';
import { readJson, respond, route } from '../../../../../lib/http';
import { updatePosition } from '../../../../../server/positions/positions';

export const dynamic = 'force-dynamic';

/** Rename and/or archive/restore a position (T1000). Other restaurants' positions are 404. */
export const PATCH = route<{ id: string }>(['shifts:write'], async ({ req, params, actor }) => {
  const input = await readJson(req);
  const result = await updatePosition(shiftDeps(actor).prisma, actor, params.id, input);
  return respond(PositionDto, result);
});
