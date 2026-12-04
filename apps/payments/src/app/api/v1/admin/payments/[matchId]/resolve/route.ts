// POST /admin/payments/{matchId}/resolve { confirmedMinutes?, reason } (T805): admin closes a dispute. Needs
// payments:admin, which no issuer mints yet (platform-admin role is a follow-up).
import { PaymentDto } from '@mesero/contracts';
import { resolveDispute } from '../../../../../../../domain/payments/disputes';
import { toPaymentDto } from '../../../../../../../domain/payments/payments';
import { paymentFlowDeps } from '../../../../../../../lib/deps';
import { readJson, respond, route } from '../../../../../../../lib/http';

export const dynamic = 'force-dynamic';

export const POST = route<{ matchId: string }>(['payments:admin'], async ({ req, params, actor, auth }) => {
  const body = ((await readJson(req)) ?? {}) as { confirmedMinutes?: unknown; reason?: unknown };
  const p = await resolveDispute(paymentFlowDeps(), { ...actor, scopes: auth.scopes }, params.matchId, body);
  return respond(PaymentDto, { status: 200, body: toPaymentDto(p) });
});
