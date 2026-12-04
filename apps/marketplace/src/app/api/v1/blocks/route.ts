// Blocks (T611): POST the worker blocks a restaurant; GET the caller's blocks by side; DELETE removes the caller's own block.
import { BlockDto } from '@mesero/contracts';
import { blockRestaurant, listBlocks, removeBlock } from '../../../../domain/blocks/blocks';
import { db } from '../../../../lib/db';
import { queryOf, readJson, respond, route } from '../../../../lib/http';

export const dynamic = 'force-dynamic';

export const POST = route(['profile:write'], async ({ req, actor, auth }) => {
  const { status, body } = await blockRestaurant({ prisma: db(), now: () => new Date() }, { ...actor, scopes: auth.scopes }, await readJson(req));
  return respond(BlockDto, { status, body });
});

export const GET = route(['profile:write'], async ({ req, actor, auth }) => {
  const body = await listBlocks(db(), { ...actor, scopes: auth.scopes }, queryOf(req));
  return respond(BlockDto.array(), { status: 200, body });
});

export const DELETE = route(['profile:write'], async ({ req, actor, auth }) => {
  const body = await removeBlock(db(), { ...actor, scopes: auth.scopes }, queryOf(req));
  return Response.json(body, { status: 200, headers: { 'cache-control': 'no-store' } });
});
