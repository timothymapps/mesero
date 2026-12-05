// Demo only (T1303): add AVAILABLE funds to the Stripe TEST platform balance, so the worker payout after a failed
// charge (DEMO.md E6, paid from platform funds) does not bounce with `balance_insufficient`. A new test account has
// $0 available, and ordinary test charges stay pending for days; `pm_card_bypassPending` lands funds as available
// at once. Test mode only: a live key is refused, a restricted or missing key skips with a note. Keys are never
// printed; errors show Stripe's code only.

export const TOPUP_CENTS = 50_000;

/**
 * What to do with the keys from .demo/stripe.env: `{ action: 'topup', key }` for an sk_test_ key, `{ action: 'skip',
 * note }` otherwise. Throws for a live key (sk_live_ / rk_live_).
 */
export function topUpPlan(keys) {
  const key = keys?.STRIPE_SECRET_KEY;
  if (!key) return { action: 'skip', note: 'stripe: no test keys in .demo/stripe.env; skipped the test balance top-up' };
  if (/^(sk|rk)_live_/.test(key)) throw new Error('refusing a LIVE Stripe key: the demo top-up runs in test mode only');
  if (!key.startsWith('sk_test_')) return { action: 'skip', note: 'stripe: STRIPE_SECRET_KEY is not an sk_test_ key; skipped the test balance top-up' };
  return { action: 'topup', key };
}

/**
 * Runs the plan. `makeStripe(key)` builds the client (the official SDK in setup.mjs, a stub in tests). Never throws for
 * a Stripe failure (the demo still works, E6 just stays held); throws only for a live key.
 */
export async function topUpTestBalance(keys, { makeStripe, log = console.log } = {}) {
  const plan = topUpPlan(keys);
  if (plan.action === 'skip') {
    log(plan.note);
    return 'skipped';
  }
  try {
    const stripe = makeStripe(plan.key);
    const pi = await stripe.paymentIntents.create({
      amount: TOPUP_CENTS,
      currency: 'usd',
      payment_method: 'pm_card_bypassPending',
      confirm: true,
      // This account refuses payment_method_types; automatic methods without redirects work for a card.
      automatic_payment_methods: { enabled: true, allow_redirects: 'never' },
      description: 'Mesero demo: platform test balance top-up',
      metadata: { purpose: 'demo_topup' },
    });
    if (pi.status !== 'succeeded') {
      log(`stripe: test balance top-up ended as ${pi.status}; E6 payouts may stay held`);
      return 'failed';
    }
    log(`stripe: test balance topped up by $${(TOPUP_CENTS / 100).toFixed(2)} (available now)`);
    return 'topped_up';
  } catch (e) {
    const code = typeof e?.code === 'string' ? e.code : typeof e?.type === 'string' ? e.type : 'error';
    log(`stripe: test balance top-up failed (${code}); E6 payouts may stay held`);
    return 'failed';
  }
}
