// DELETE /api/v1/occupancy/{reservationId} — release (idempotent) (T401).
import { Id } from '@mesero/contracts';
import { route } from '../../../../../lib/http';
import { CalendarError, parseInput } from '../../../../../server/errors';
import { occupancyDeps } from '../../../../../server/occupancy/deps';
import { release } from '../../../../../server/occupancy/service';

export const dynamic = 'force-dynamic';

export const DELETE = route<{ reservationId: string }>(['occupancy:reserve'], async ({ params, actor }) => {
  const reservationId = parseInput(Id, params.reservationId);
  if (!actor.tenantId) throw new CalendarError('FORBIDDEN_TENANT');
  await release(occupancyDeps(), { tenantId: actor.tenantId }, reservationId);
  return new Response(null, { status: 204, headers: { 'cache-control': 'no-store' } });
});
