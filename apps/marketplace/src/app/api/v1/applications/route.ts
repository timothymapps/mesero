// POST /applications (T609): a worker applies to a public posting.
import { OfferDto } from '@mesero/contracts';
import { createApplication } from '../../../../domain/offers/offers';
import { offerDeps } from '../../../../lib/deps';
import { readJson, respond, route } from '../../../../lib/http';

export const dynamic = 'force-dynamic';

export const POST = route(['offers:write'], async ({ req, actor, auth }) => {
  const body = await createApplication(offerDeps(), { ...actor, scopes: auth.scopes }, await readJson(req));
  return respond(OfferDto, { status: 201, body });
});
