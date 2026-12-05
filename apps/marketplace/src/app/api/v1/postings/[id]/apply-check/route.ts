// GET /postings/{id}/apply-check (T1501): is the caller already busy in this posting's window? Answers a boolean only.
import { ApplyCheckDto } from '@mesero/contracts';
import { applyCheck } from '../../../../../../domain/offers/offers';
import { offerDeps } from '../../../../../../lib/deps';
import { respond, route } from '../../../../../../lib/http';

export const dynamic = 'force-dynamic';

export const GET = route<{ id: string }>(['offers:write'], async ({ params, actor, auth }) => {
  const body = await applyCheck(offerDeps(), { ...actor, scopes: auth.scopes }, params.id);
  return respond(ApplyCheckDto, { status: 200, body });
});
