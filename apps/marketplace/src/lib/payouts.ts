// Payouts gate (T609, real in T802). A worker may not apply to or accept a paid posting unless Payments reports
// payouts enabled for them. Every posting has an hourly rate, so every posting counts as paid.
// Marketplace → Payments: GET /api/v1/accounts/me, token iss marketplace, aud payments, sub = the worker,
// scope payments:read. 404 (no account yet) = not enabled. Anything else unexpected fails closed (UNAVAILABLE).
import { AccountStatusDto } from '@mesero/contracts';
import { signServiceToken } from '@mesero/service-auth';
import { MarketplaceError } from '../server/errors';

export interface PayoutsGate {
  payoutsEnabled(userId: string): Promise<boolean>;
}

/** Local development without a Payments service: every worker passes. Never used in production (deps.ts). */
export const payoutsNotRequiredYet: PayoutsGate = { payoutsEnabled: () => Promise.resolve(true) };

export const PAYMENTS_TIMEOUT_MS = 5_000;

export class HttpPayouts implements PayoutsGate {
  constructor(private readonly opts: { baseUrl: string; privateKeyPem: string; fetch?: typeof fetch; timeoutMs?: number }) {}

  async payoutsEnabled(userId: string): Promise<boolean> {
    const token = await signServiceToken({
      privateKeyPem: this.opts.privateKeyPem,
      iss: 'marketplace',
      aud: 'payments',
      sub: userId,
      scope: ['payments:read'],
      ttlSeconds: 60,
    });
    let res: Response;
    try {
      res = await (this.opts.fetch ?? fetch)(`${this.opts.baseUrl.replace(/\/+$/, '')}/api/v1/accounts/me`, {
        headers: { authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(this.opts.timeoutMs ?? PAYMENTS_TIMEOUT_MS),
        cache: 'no-store',
      });
    } catch {
      throw new MarketplaceError('UNAVAILABLE');
    }
    if (res.status === 404) return false;
    if (res.status !== 200) throw new MarketplaceError('UNAVAILABLE');
    const parsed = AccountStatusDto.safeParse(await res.json().catch(() => null));
    if (!parsed.success) throw new MarketplaceError('UNAVAILABLE');
    return parsed.data.payoutsEnabled;
  }
}

/** Production without Payments configured: nobody passes (fail closed). */
export const payoutsUnavailable: PayoutsGate = {
  payoutsEnabled: () => Promise.reject(new MarketplaceError('UNAVAILABLE')),
};
