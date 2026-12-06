// /api/v1/shifts/{id}/gig — Marketplace only (T1505, "Publicar como gig"). POST turns an open schedule shift into the
// shift of a gig posting; DELETE puts it back when the posting is cancelled. Needs `shifts:write` AND a token issued by
// `marketplace`: a shift changed here without a posting would be a gig nobody can apply to, so Core cannot call it.
import { ShiftDto } from '@mesero/contracts';
import { shiftDeps } from '../../../../../../lib/deps';
import { readJson, respond, route } from '../../../../../../lib/http';
import { WorkforceError } from '../../../../../../server/shifts/errors';
import { postShiftAsGig, unpostGigShift } from '../../../../../../server/shifts/gig-posting';

export const dynamic = 'force-dynamic';

export const POST = route<{ id: string }>(['shifts:write'], async ({ req, params, auth, actor }) => {
  if (auth.callerService !== 'marketplace') throw new WorkforceError('FORBIDDEN');
  const input = await readJson(req);
  const result = await postShiftAsGig(shiftDeps(actor), actor, params.id, input);
  return respond(ShiftDto, result);
});

export const DELETE = route<{ id: string }>(['shifts:write'], async ({ params, auth, actor }) => {
  if (auth.callerService !== 'marketplace') throw new WorkforceError('FORBIDDEN');
  const result = await unpostGigShift(shiftDeps(actor), actor, params.id);
  return respond(ShiftDto, result);
});
