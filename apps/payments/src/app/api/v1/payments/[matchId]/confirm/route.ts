// POST /payments/{matchId}/confirm (T803): the restaurant's owner/manager confirms the worked hours; the payment is
// charged off-session and the worker paid. Tenant token + payments:write; anyone else gets 404.
import { PaymentDto } from '@mesero/contracts';
import { confirmPayment, toPaymentDto } from '../../../../../../domain/payments/payments';
import { paymentFlowDeps } from '../../../../../../lib/deps';
import { readJson, respond, route } from '../../../../../../lib/http';

export const dynamic = 'force-dynamic';

export const POST = route<{ matchId: string }>(['payments:write'], async ({ req, params, actor, auth }) => {
  const input = req.headers.get('content-type')?.includes('application/json') ? await readJson(req) : {};
  const p = await confirmPayment(paymentFlowDeps(), { ...actor, scopes: auth.scopes }, params.matchId, input);
  return respond(PaymentDto, { status: 200, body: toPaymentDto(p) });
});
