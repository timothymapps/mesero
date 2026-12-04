// POST /matches/{id}/complete — owner/manager marks the booked shift as worked (CONFIRMED → COMPLETED).
import { MatchDto } from '@mesero/contracts';
import { completeMatch } from '../../../../../../domain/offers/offers';
import { offerDeps } from '../../../../../../lib/deps';
import { readJson, respond, route } from '../../../../../../lib/http';

export const dynamic = 'force-dynamic';

export const POST = route<{ id: string }>(['matches:write'], async ({ req, params, actor, auth }) => {
  // The body is optional (no adjustment); when sent it must be JSON (size-capped, 400 on bad JSON).
  const input = req.headers.get('content-type')?.includes('application/json') ? await readJson(req) : {};
  const body = await completeMatch(offerDeps(), { ...actor, scopes: auth.scopes }, params.id, input);
  return respond(MatchDto, { status: 200, body });
});
