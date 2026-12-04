// POST /admin/payments/{matchId}/write-off (T805, P9): admin stops collecting a FAILED charge. payments:admin only.
import { PaymentDto } from '@mesero/contracts';
import { writeOff } from '../../../../../../../domain/payments/disputes';
import { toPaymentDto } from '../../../../../../../domain/payments/payments';
import { paymentFlowDeps } from '../../../../../../../lib/deps';
import { respond, route } from '../../../../../../../lib/http';

export const dynamic = 'force-dynamic';

export const POST = route<{ matchId: string }>(['payments:admin'], async ({ params, actor, auth }) => {
  const p = await writeOff(paymentFlowDeps(), { ...actor, scopes: auth.scopes }, params.matchId);
  return respond(PaymentDto, { status: 200, body: toPaymentDto(p) });
});
