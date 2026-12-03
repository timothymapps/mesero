// POST /api/v1/occupancy/check-many — free/busy for up to 50 (person, range) pairs, no reasons (T401).
import { CheckManyBody, CheckManyDto } from '@mesero/contracts';
import { readJson, respond, route } from '../../../../../lib/http';
import { parseInput } from '../../../../../server/errors';
import { occupancyDeps } from '../../../../../server/occupancy/deps';
import { checkMany } from '../../../../../server/occupancy/service';

export const dynamic = 'force-dynamic';

export const POST = route(['occupancy:read'], async ({ req }) => {
  const body = parseInput(CheckManyBody, await readJson(req));
  return respond(CheckManyDto, { status: 200, body: await checkMany(occupancyDeps(), body) });
});
