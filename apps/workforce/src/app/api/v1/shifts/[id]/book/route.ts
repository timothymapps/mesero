// POST /api/v1/shifts/{id}/book — Marketplace only (T609): put the booked worker on the open GIG shift.
// Needs the `shifts:book` scope AND a token issued by `marketplace` (Core never mints this scope; only the
// marketplace signing key can produce issuer `marketplace`). Idempotency-Key = the match id.
import { ShiftDto } from '@mesero/contracts';
import { shiftDeps } from '../../../../../../lib/deps';
import { idempotencyKey, readJson, respond, route } from '../../../../../../lib/http';
import { WorkforceError } from '../../../../../../server/shifts/errors';
import { bookGigShift } from '../../../../../../server/shifts/service';

export const dynamic = 'force-dynamic';

export const POST = route<{ id: string }>(['shifts:book'], async ({ req, params, auth, actor }) => {
  if (auth.callerService !== 'marketplace') throw new WorkforceError('FORBIDDEN');
  const key = idempotencyKey(req);
  const input = await readJson(req);
  const result = await bookGigShift(shiftDeps(actor), actor, params.id, input, key);
  return respond(ShiftDto, result);
});
