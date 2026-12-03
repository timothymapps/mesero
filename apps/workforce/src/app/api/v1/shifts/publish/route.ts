import { PublishShiftsResult } from '@mesero/contracts';
import { shiftDeps } from '../../../../../lib/deps';
import { idempotencyKey, readJson, respond, route } from '../../../../../lib/http';
import { publishShifts } from '../../../../../server/shifts/service';

export const dynamic = 'force-dynamic';

export const POST = route(['shifts:write'], async ({ req, actor }) => {
  const key = idempotencyKey(req);
  const input = await readJson(req);
  const result = await publishShifts(shiftDeps(actor), actor, input, key);
  return respond(PublishShiftsResult, result);
});
