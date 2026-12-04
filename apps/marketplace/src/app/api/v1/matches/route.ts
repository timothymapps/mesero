// GET /matches?role&status (T609): the caller's matches as worker, or the restaurant's (owner/manager).
import { MatchDto } from '@mesero/contracts';
import { listMatches } from '../../../../domain/offers/offers';
import { db } from '../../../../lib/db';
import { queryOf, respond, route } from '../../../../lib/http';

export const dynamic = 'force-dynamic';

export const GET = route(['matches:read'], async ({ req, actor, auth }) => {
  const body = await listMatches(db(), { ...actor, scopes: auth.scopes }, queryOf(req));
  return respond(MatchDto.array(), { status: 200, body });
});
