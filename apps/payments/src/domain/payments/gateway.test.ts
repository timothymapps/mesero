// T1303: a transfer error from Stripe is either an outage (same key, retry) or a rejection (typed, with Stripe's
// code, next attempt key). Uses the SDK's own error classes over a stub client; never the network.
import Stripe from 'stripe';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { classifyTransferError, FakeStripe, GatewayUnavailableError, StripeGateway, TransferRejectedError } from './gateway';

const req = { amountCents: 9000, destinationAccountId: 'acct_123', paymentId: 'p1', sourceChargeId: null };

function gatewayThrowing(err: unknown): StripeGateway {
  const stub = { transfers: { create: vi.fn().mockRejectedValue(err) } };
  return new StripeGateway(stub as unknown as Stripe);
}

describe('transfer errors: outage vs rejection', () => {
  afterEach(() => vi.restoreAllMocks());

  it('a Stripe rejection (balance_insufficient) becomes TransferRejectedError with the code only', async () => {
    const err = new Stripe.errors.StripeInvalidRequestError({ message: 'Insufficient funds in acct_123 for $90.00', code: 'balance_insufficient', statusCode: 400 });
    const p = gatewayThrowing(err).createTransfer(req, 'mesero:transfer:p1');
    await expect(p).rejects.toBeInstanceOf(TransferRejectedError);
    await expect(gatewayThrowing(err).createTransfer(req, 'k')).rejects.toMatchObject({ code: 'balance_insufficient' });
    const e = classifyTransferError(err);
    expect(e.message).not.toMatch(/acct_|\$/);
    expect(classifyTransferError(new Stripe.errors.StripeCardError({ code: 'card_declined' }))).toMatchObject({ code: 'card_declined' });
    expect(classifyTransferError(new Stripe.errors.StripeInvalidRequestError({}))).toMatchObject({ code: 'transfer_rejected' });
    expect(classifyTransferError(new Stripe.errors.StripeInvalidRequestError({ code: 'Weird Code!' }))).toMatchObject({ code: 'transfer_rejected' });
  });

  it('connection errors, 5xx, rate limits, idempotency conflicts and unknown errors are outages (keep the key)', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const outages: unknown[] = [
      new Stripe.errors.StripeConnectionError({ message: 'ECONNRESET' }),
      new Stripe.errors.StripeAPIError({ statusCode: 500 }),
      new Stripe.errors.StripeRateLimitError({ statusCode: 429, code: 'rate_limit' }),
      new Stripe.errors.StripeIdempotencyError({ code: 'idempotency_key_in_use' }),
      new Stripe.errors.StripeAuthenticationError({}),
      { type: 'StripeInvalidRequestError', statusCode: 503 },
      new Error('socket hang up'),
      undefined,
    ];
    for (const err of outages) {
      expect(classifyTransferError(err)).toBeInstanceOf(GatewayUnavailableError);
      await expect(gatewayThrowing(err).createTransfer(req, 'k')).rejects.toBeInstanceOf(GatewayUnavailableError);
    }
    // The log line carries the error type/code only: never the message, the account or the amount.
    const logged = JSON.stringify(warn.mock.calls);
    expect(logged).not.toMatch(/acct_|9000|ECONNRESET|socket/);
  });

  it('FakeStripe replays a rejection under the same key, like Stripe, and accepts a new key once funds exist', async () => {
    const fake = new FakeStripe();
    fake.transferRejection = 'balance_insufficient';
    await expect(fake.createTransfer(req, 'k0')).rejects.toMatchObject({ code: 'balance_insufficient' });
    fake.transferRejection = null;
    await expect(fake.createTransfer(req, 'k0')).rejects.toBeInstanceOf(TransferRejectedError);
    await expect(fake.createTransfer(req, 'k1')).resolves.toMatchObject({ id: `tr_${fake.tag}_1` });
  });
});
