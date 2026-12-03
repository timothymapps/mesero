import { page, ShiftDto } from '@mesero/contracts';
import { shiftDeps } from '../../../../lib/deps';
import { idempotencyKey, queryOf, readJson, respond, route } from '../../../../lib/http';
import { listShifts } from '../../../../server/shifts/queries';
import { createShift } from '../../../../server/shifts/service';

export const dynamic = 'force-dynamic';

export const GET = route(['shifts:read'], async ({ req, actor }) => {
  const body = await listShifts(shiftDeps(actor).prisma, actor, queryOf(req));
  return respond(page(ShiftDto), { status: 200, body });
});

export const POST = route(['shifts:write'], async ({ req, actor }) => {
  const key = idempotencyKey(req);
  const input = await readJson(req);
  const result = await createShift(shiftDeps(actor), actor, input, key);
  return respond(ShiftDto, result);
});
