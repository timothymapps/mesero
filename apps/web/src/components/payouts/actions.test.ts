import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ startOnboarding: vi.fn(), redirect: vi.fn() }));

vi.mock('next/navigation', () => ({
  // Like the real redirect(): it throws NEXT_REDIRECT, so nothing after it runs.
  redirect: (url: string) => {
    m.redirect(url);
    throw new Error('NEXT_REDIRECT');
  },
}));
vi.mock('lib/session', () => ({ requireUser: async () => ({ id: 'w1', name: 'Ana R', phoneVerified: true, isPlatformAdmin: false }) }));
vi.mock('server/clients', () => ({
  workerContext: (userId: string) => ({ userId, scopes: [] }),
  payments: () => ({ startOnboarding: m.startOnboarding }),
}));

import { startOnboardingAction } from './actions';

describe('startOnboardingAction', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('redirects the session user to the Stripe onboarding link the service returned', async () => {
    m.startOnboarding.mockResolvedValue({ onboardingUrl: 'https://connect.stripe.com/setup/e/acct_1/abc' });
    await expect(startOnboardingAction(null, new FormData())).rejects.toThrow('NEXT_REDIRECT');
    expect(m.startOnboarding).toHaveBeenCalledWith({ userId: 'w1', scopes: [] });
    expect(m.redirect).toHaveBeenCalledWith('https://connect.stripe.com/setup/e/acct_1/abc');
  });

  it('an outage returns a code without redirecting and without the service text', async () => {
    m.startOnboarding.mockRejectedValue(new Error('connect ECONNREFUSED 10.0.0.5:4010 acct_secret'));
    const res = await startOnboardingAction(null, new FormData());
    expect(res).toEqual({ ok: false, code: 'UNAVAILABLE' });
    expect(JSON.stringify(res)).not.toMatch(/ECONNREFUSED|acct_secret/);
    expect(m.redirect).not.toHaveBeenCalled();
  });
});
