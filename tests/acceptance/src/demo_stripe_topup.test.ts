// T1303: the demo setup tops up the Stripe TEST platform balance only with an sk_test_ key, refuses live keys, skips
// with a note otherwise, and never prints a key. Stripe is a stub here (no network).
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, expect, it, vi } from 'vitest';

type Keys = Record<string, string>;
interface TopUpModule {
  TOPUP_CENTS: number;
  topUpPlan(keys: Keys): { action: 'skip'; note: string } | { action: 'topup'; key: string };
  topUpTestBalance(keys: Keys, opts: { makeStripe: (key: string) => unknown; log?: (line: string) => void }): Promise<string>;
}

const modulePath = fileURLToPath(new URL('../../../scripts/demo/stripe-topup.mjs', import.meta.url));
const load = async (): Promise<TopUpModule> => (await import(pathToFileURL(modulePath).href)) as TopUpModule;

function stubStripe(result: { status?: string; error?: unknown }) {
  const create = vi.fn(async () => {
    if (result.error) throw result.error;
    return { id: 'pi_x', status: result.status ?? 'succeeded' };
  });
  return { create, makeStripe: vi.fn(() => ({ paymentIntents: { create } })) };
}

describe('demo setup: Stripe test balance top-up', () => {
  it('refuses live keys (secret and restricted) before building a client', async () => {
    const m = await load();
    for (const key of ['sk_live_fake', 'rk_live_fake']) {
      const s = stubStripe({});
      await expect(m.topUpTestBalance({ STRIPE_SECRET_KEY: key }, { makeStripe: s.makeStripe, log: () => {} })).rejects.toThrow(/LIVE/);
      expect(s.makeStripe).not.toHaveBeenCalled();
    }
  });

  it('skips with a note when there is no key or it is not an sk_test_ key', async () => {
    const m = await load();
    const cases: Keys[] = [{}, { STRIPE_SECRET_KEY: 'rk_test_fake' }];
    for (const keys of cases) {
      const s = stubStripe({});
      const lines: string[] = [];
      expect(await m.topUpTestBalance(keys, { makeStripe: s.makeStripe, log: (l) => lines.push(l) })).toBe('skipped');
      expect(s.makeStripe).not.toHaveBeenCalled();
      expect(lines.join('\n')).toMatch(/skipped/);
    }
  });

  it('tops up with pm_card_bypassPending and automatic methods without redirects; never logs the key', async () => {
    const m = await load();
    const s = stubStripe({});
    const lines: string[] = [];
    expect(await m.topUpTestBalance({ STRIPE_SECRET_KEY: 'sk_test_fake' }, { makeStripe: s.makeStripe, log: (l) => lines.push(l) })).toBe('topped_up');
    expect(s.makeStripe).toHaveBeenCalledWith('sk_test_fake');
    expect(s.create).toHaveBeenCalledWith(
      expect.objectContaining({
        amount: m.TOPUP_CENTS,
        currency: 'usd',
        payment_method: 'pm_card_bypassPending',
        confirm: true,
        automatic_payment_methods: { enabled: true, allow_redirects: 'never' },
      }),
    );
    expect(s.create.mock.calls[0]).not.toContainEqual(expect.objectContaining({ payment_method_types: expect.anything() }));
    expect(lines.join('\n')).not.toContain('sk_test_');
  });

  it('a Stripe failure is reported by code only and does not fail setup', async () => {
    const m = await load();
    const s = stubStripe({ error: Object.assign(new Error('secret detail sk_test_fake'), { code: 'parameter_unknown' }) });
    const lines: string[] = [];
    expect(await m.topUpTestBalance({ STRIPE_SECRET_KEY: 'sk_test_fake' }, { makeStripe: s.makeStripe, log: (l) => lines.push(l) })).toBe('failed');
    expect(lines.join('\n')).toContain('parameter_unknown');
    expect(lines.join('\n')).not.toMatch(/sk_test_|secret detail/);
  });
});
