// Blocks (T611), restaurant side: POST blocks a worker for the token's restaurant (postings:write required).
import { BlockDto } from '@mesero/contracts';
import { blockWorker } from '../../../../../domain/blocks/blocks';
import { db } from '../../../../../lib/db';
import { readJson, respond, route } from '../../../../../lib/http';

export const dynamic = 'force-dynamic';

export const POST = route(['profile:write'], async ({ req, actor, auth }) => {
  const { status, body } = await blockWorker({ prisma: db(), now: () => new Date() }, { ...actor, scopes: auth.scopes }, await readJson(req));
  return respond(BlockDto, { status, body });
});
