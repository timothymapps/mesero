import { HoursDto } from '@mesero/contracts';
import { shiftDeps } from '../../../../lib/deps';
import { queryOf, respond, route } from '../../../../lib/http';
import { getHours } from '../../../../server/hours/queries';

export const dynamic = 'force-dynamic';

export const GET = route(['hours:read'], async ({ req, actor }) => {
  const body = await getHours(shiftDeps(actor).prisma, actor, queryOf(req));
  return respond(HoursDto, { status: 200, body });
});
