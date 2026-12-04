// POST /payments/{matchId}/dispute { reason } (T805): the worker or the restaurant, within the dispute window.
import { PaymentDto } from '@mesero/contracts';
import { openDispute } from '../../../../../../domain/payments/disputes';
import { toPaymentDto } from '../../../../../../domain/payments/payments';
import { disputeDeps } from '../../../../../../lib/deps';
import { readJson, respond, route } from '../../../../../../lib/http';

export const dynamic = 'force-dynamic';

export const POST = route<{ matchId: string }>(['payments:write'], async ({ req, params, actor, auth }) => {
  const p = await openDispute(disputeDeps(), { ...actor, scopes: auth.scopes }, params.matchId, await readJson(req));
  return respond(PaymentDto, { status: 200, body: toPaymentDto(p) });
});
