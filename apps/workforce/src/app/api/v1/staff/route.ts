import { StaffList } from '@mesero/contracts';
import { shiftDeps } from '../../../../lib/deps';
import { queryOf, respond, route } from '../../../../lib/http';
import { listStaff } from '../../../../server/staff/queries';

export const dynamic = 'force-dynamic';

export const GET = route(['staff:read'], async ({ req, actor }) => {
  const body = await listStaff(shiftDeps(actor).prisma, actor, queryOf(req));
  return respond(StaffList, { status: 200, body });
});
