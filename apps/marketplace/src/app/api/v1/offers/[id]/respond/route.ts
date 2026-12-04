// POST /offers/{id}/respond (T609): ACCEPT/DECLINE by the side that did not create the offer.
import { RespondOfferResult } from '@mesero/contracts';
import { respondToOffer } from '../../../../../../domain/offers/offers';
import { offerDeps } from '../../../../../../lib/deps';
import { readJson, respond, route } from '../../../../../../lib/http';

export const dynamic = 'force-dynamic';

export const POST = route<{ id: string }>(['offers:write'], async ({ req, params, actor, auth }) => {
  const body = await respondToOffer(offerDeps(), { ...actor, scopes: auth.scopes }, params.id, await readJson(req));
  return respond(RespondOfferResult, { status: 200, body });
});
