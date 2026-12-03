import { SwapDto, SwapList } from '@mesero/contracts';
import { shiftDeps } from '../../../../lib/deps';
import { queryOf, readJson, respond, route } from '../../../../lib/http';
import { createSwap, listSwaps } from '../../../../server/swaps/swaps';

export const dynamic = 'force-dynamic';

export const GET = route(['shifts:read'], async ({ req, actor, auth }) => {
  const manager = auth.scopes.includes('shifts:write');
  const body = await listSwaps(shiftDeps(actor).prisma, actor, queryOf(req), { manager });
  return respond(SwapList, { status: 200, body });
});

export const POST = route(['shifts:read'], async ({ req, actor }) => {
  const input = await readJson(req);
  const result = await createSwap(shiftDeps(actor).prisma, actor, input);
  return respond(SwapDto, result);
});
