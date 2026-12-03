import { SwapDto } from '@mesero/contracts';
import { shiftDeps } from '../../../../../../lib/deps';
import { readJson, respond, route } from '../../../../../../lib/http';
import { decideSwap } from '../../../../../../server/swaps/swaps';

export const dynamic = 'force-dynamic';

export const POST = route<{ id: string }>(['shifts:write'], async ({ req, params, actor }) => {
  const input = await readJson(req);
  const result = await decideSwap(shiftDeps(actor), actor, params.id, input);
  return respond(SwapDto, result);
});
