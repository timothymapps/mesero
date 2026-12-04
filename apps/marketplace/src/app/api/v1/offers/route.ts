// Offers (T609): POST restaurant → worker (owner/manager of the posting's restaurant); GET by side.
import { OfferDto } from '@mesero/contracts';
import { createOffer, listOffers } from '../../../../domain/offers/offers';
import { db } from '../../../../lib/db';
import { offerDeps } from '../../../../lib/deps';
import { imagePolicy } from '../../../../lib/images';
import { queryOf, readJson, respond, route } from '../../../../lib/http';

export const dynamic = 'force-dynamic';

export const POST = route(['offers:write'], async ({ req, actor, auth }) => {
  const body = await createOffer(offerDeps(), { ...actor, scopes: auth.scopes }, await readJson(req));
  return respond(OfferDto, { status: 201, body });
});

export const GET = route(['offers:read'], async ({ req, actor, auth }) => {
  const body = await listOffers(db(), { ...actor, scopes: auth.scopes }, queryOf(req), imagePolicy());
  return respond(OfferDto.array(), { status: 200, body });
});
