import { verifyServiceToken } from '@mesero/service-auth';
import { exportPKCS8, exportSPKI, generateKeyPair } from 'jose';
import { beforeAll, describe, expect, it } from 'vitest';
import { HttpPayouts, payoutsUnavailable } from './payouts';

const W = '00000000-0000-4000-8000-0000000000e1';
let priv = '';
let pub = '';
beforeAll(async () => {
  const pair = await generateKeyPair('ES256', { extractable: true });
  priv = await exportPKCS8(pair.privateKey);
  pub = await exportSPKI(pair.publicKey);
});

function gate(handler: (req: Request) => Response | Promise<Response>, seen: Request[] = []) {
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = new Request(input, init);
    seen.push(req);
    return handler(req);
  }) as typeof fetch;
  return new HttpPayouts({ baseUrl: 'https://pay.test/', privateKeyPem: priv, fetch: fetchImpl });
}
const status = (payoutsEnabled: boolean) => Response.json({ detailsSubmitted: true, chargesEnabled: true, payoutsEnabled });

describe('HttpPayouts (Marketplace → Payments)', () => {
  it('asks GET /accounts/me as the worker: iss marketplace, aud payments, payments:read, no tenant', async () => {
    const seen: Request[] = [];
    expect(await gate(() => status(true), seen).payoutsEnabled(W)).toBe(true);
    expect(new URL(seen[0]!.url).pathname).toBe('/api/v1/accounts/me');
    const c = await verifyServiceToken(seen[0]!.headers.get('authorization')!.replace(/^Bearer /, ''), { audience: 'payments', trustedKeys: { marketplace: pub } });
    expect(c).toMatchObject({ callerService: 'marketplace', userId: W });
    expect(c.scopes).toEqual(['payments:read']);
    expect(c.tenantId ?? null).toBeNull();
  });

  it('payouts off or no account (404) → false', async () => {
    expect(await gate(() => status(false)).payoutsEnabled(W)).toBe(false);
    expect(await gate(() => new Response(null, { status: 404 })).payoutsEnabled(W)).toBe(false);
  });

  it('fails closed: outage, 5xx, 401 or a malformed answer → UNAVAILABLE, never true', async () => {
    for (const h of [
      () => Promise.reject(new TypeError('fetch failed')),
      () => new Response(null, { status: 503 }),
      () => new Response(null, { status: 401 }),
      () => Response.json({ payoutsEnabled: 'yes' }),
    ]) {
      await expect(gate(h as () => Response).payoutsEnabled(W)).rejects.toMatchObject({ code: 'UNAVAILABLE' });
    }
    await expect(payoutsUnavailable.payoutsEnabled(W)).rejects.toMatchObject({ code: 'UNAVAILABLE' });
  });
});
