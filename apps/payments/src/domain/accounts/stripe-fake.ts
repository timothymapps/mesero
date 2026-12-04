// Test double for the Stripe subset in accounts.ts. Keyed like Stripe: the same idempotency key returns the same
// account. Records every call so tests can assert what was (and was not) sent.
import type { StripeAccountSnapshot, StripeAccounts } from './accounts';

export interface FakeStripe {
  api: StripeAccounts;
  /** Accounts by Stripe id (the test may change flags to simulate what Stripe now says). */
  accounts: Map<string, StripeAccountSnapshot>;
  createCalls: { params: Record<string, unknown>; idempotencyKey: string }[];
  retrieveCalls: string[];
  linkCalls: Record<string, unknown>[];
  /** The next call (of any kind) rejects with this error, once. */
  failNext(error: Error): void;
  reset(): void;
}

export function fakeStripe(): FakeStripe {
  let n = 0;
  let failure: Error | null = null;
  const byKey = new Map<string, string>();
  const f: FakeStripe = {
    accounts: new Map(),
    createCalls: [],
    retrieveCalls: [],
    linkCalls: [],
    failNext(error) {
      failure = error;
    },
    reset() {
      n = 0;
      failure = null;
      byKey.clear();
      f.accounts.clear();
      f.createCalls.length = 0;
      f.retrieveCalls.length = 0;
      f.linkCalls.length = 0;
    },
    api: {
      accounts: {
        async create(params, opts) {
          f.createCalls.push({ params, idempotencyKey: opts.idempotencyKey });
          if (failure) throw takeFailure();
          const known = byKey.get(opts.idempotencyKey);
          if (known) return { ...f.accounts.get(known)! };
          const id = `acct_test_${++n}`;
          byKey.set(opts.idempotencyKey, id);
          const snapshot = { id, details_submitted: false, charges_enabled: false, payouts_enabled: false };
          f.accounts.set(id, snapshot);
          return { ...snapshot };
        },
        async retrieve(id) {
          f.retrieveCalls.push(id);
          if (failure) throw takeFailure();
          const a = f.accounts.get(id);
          if (!a) throw new Error('no such account');
          return { ...a };
        },
      },
      accountLinks: {
        async create(params) {
          f.linkCalls.push(params);
          if (failure) throw takeFailure();
          return { url: `https://connect.stripe.com/setup/e/${String(params.account)}/test` };
        },
      },
    },
  };
  function takeFailure(): Error {
    const e = failure!;
    failure = null;
    return e;
  }
  return f;
}
