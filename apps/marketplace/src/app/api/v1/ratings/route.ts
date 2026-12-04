// Ratings (T611): POST rate a completed match (201 create, 200 edit within 24 h); GET the match's ratings (parties only).
import { RatingDto } from '@mesero/contracts';
import { listRatingsForMatch, rateMatch } from '../../../../domain/ratings/ratings';
import { db } from '../../../../lib/db';
import { queryOf, readJson, respond, route } from '../../../../lib/http';

export const dynamic = 'force-dynamic';

export const POST = route(['ratings:write'], async ({ req, actor, auth }) => {
  const result = await rateMatch({ prisma: db(), now: () => new Date() }, { ...actor, scopes: auth.scopes }, await readJson(req));
  return respond(RatingDto, result);
});

export const GET = route(['ratings:write'], async ({ req, actor, auth }) => {
  const body = await listRatingsForMatch(db(), { ...actor, scopes: auth.scopes }, queryOf(req));
  return respond(RatingDto.array(), { status: 200, body });
});
