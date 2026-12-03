import { ShiftDto } from '@mesero/contracts';
import { shiftDeps } from '../../../../../../lib/deps';
import { idempotencyKey, readJson, respond, route } from '../../../../../../lib/http';
import { unassignShift } from '../../../../../../server/shifts/service';

export const dynamic = 'force-dynamic';

export const POST = route<{ id: string }>(['shifts:write'], async ({ req, params, actor }) => {
  const key = idempotencyKey(req);
  const input = await readJson(req);
  const result = await unassignShift(shiftDeps(actor), actor, params.id, input, key);
  return respond(ShiftDto, result);
});
