// POST /api/v1/swaps/{id}/cancel (T1505): the person who asked withdraws their own pending swap.
import { SwapDto } from '@mesero/contracts';
import { shiftDeps } from '../../../../../../lib/deps';
import { respond, route } from '../../../../../../lib/http';
import { cancelSwap } from '../../../../../../server/swaps/swaps';

export const dynamic = 'force-dynamic';

export const POST = route<{ id: string }>(['shifts:read'], async ({ params, actor }) => {
  const result = await cancelSwap(shiftDeps(actor).prisma, actor, params.id);
  return respond(SwapDto, result);
});
