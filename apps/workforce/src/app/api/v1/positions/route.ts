import { PositionDto, PositionList } from '@mesero/contracts';
import { shiftDeps } from '../../../../lib/deps';
import { queryOf, readJson, respond, route } from '../../../../lib/http';
import { createPosition, listPositions } from '../../../../server/positions/positions';

export const dynamic = 'force-dynamic';

export const GET = route(['shifts:read'], async ({ req, actor }) => {
  const body = await listPositions(shiftDeps(actor).prisma, actor, queryOf(req));
  return respond(PositionList, { status: 200, body });
});

export const POST = route(['shifts:write'], async ({ req, actor }) => {
  const input = await readJson(req);
  const result = await createPosition(shiftDeps(actor).prisma, actor, input);
  return respond(PositionDto, result);
});
