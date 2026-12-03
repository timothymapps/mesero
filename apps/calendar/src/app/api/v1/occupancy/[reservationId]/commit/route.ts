// POST /api/v1/occupancy/{reservationId}/commit — the reservation becomes the shift's SHIFT block (T401).
import { CommitOccupancyBody, Id } from '@mesero/contracts';
import { readJson, route } from '../../../../../../lib/http';
import { CalendarError, parseInput } from '../../../../../../server/errors';
import { occupancyDeps } from '../../../../../../server/occupancy/deps';
import { commit } from '../../../../../../server/occupancy/service';

export const dynamic = 'force-dynamic';

export const POST = route<{ reservationId: string }>(['occupancy:reserve'], async ({ req, params, actor }) => {
  const reservationId = parseInput(Id, params.reservationId);
  const { shiftId } = parseInput(CommitOccupancyBody, await readJson(req));
  if (!actor.tenantId) throw new CalendarError('FORBIDDEN_TENANT');
  await commit(occupancyDeps(), { tenantId: actor.tenantId }, reservationId, shiftId);
  return new Response(null, { status: 204, headers: { 'cache-control': 'no-store' } });
});
