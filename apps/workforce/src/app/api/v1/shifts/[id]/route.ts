import { ShiftDto } from '@mesero/contracts';
import { shiftDeps } from '../../../../../lib/deps';
import { idempotencyKey, readJson, respond, route } from '../../../../../lib/http';
import { getShift } from '../../../../../server/shifts/queries';
import { cancelShift, updateShift } from '../../../../../server/shifts/service';

export const dynamic = 'force-dynamic';

export const GET = route<{ id: string }>(['shifts:read'], async ({ params, actor }) => {
  const body = await getShift(shiftDeps(actor).prisma, actor, params.id);
  return respond(ShiftDto, { status: 200, body });
});

export const PATCH = route<{ id: string }>(['shifts:write'], async ({ req, params, actor }) => {
  const key = idempotencyKey(req);
  const input = await readJson(req);
  const result = await updateShift(shiftDeps(actor), actor, params.id, input, key);
  return respond(ShiftDto, result);
});

export const DELETE = route<{ id: string }>(['shifts:write'], async ({ params, actor }) => {
  const result = await cancelShift(shiftDeps(actor), actor, params.id);
  return respond(ShiftDto, result);
});
