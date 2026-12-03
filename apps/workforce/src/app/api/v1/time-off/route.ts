import { TimeOffDto, TimeOffList } from '@mesero/contracts';
import { shiftDeps } from '../../../../lib/deps';
import { queryOf, readJson, respond, route } from '../../../../lib/http';
import { createTimeOff, listTimeOff } from '../../../../server/time-off/time-off';

export const dynamic = 'force-dynamic';

export const GET = route(['shifts:read'], async ({ req, actor, auth }) => {
  const manager = auth.scopes.includes('shifts:write');
  const body = await listTimeOff(shiftDeps(actor).prisma, actor, queryOf(req), { manager });
  return respond(TimeOffList, { status: 200, body });
});

export const POST = route(['shifts:read'], async ({ req, actor }) => {
  const input = await readJson(req);
  const result = await createTimeOff(shiftDeps(actor).prisma, actor, input);
  return respond(TimeOffDto, result);
});
