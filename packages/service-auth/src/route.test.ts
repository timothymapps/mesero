import { exportPKCS8, exportSPKI, generateKeyPair } from 'jose';
import { beforeAll, describe, expect, it } from 'vitest';
import { TenantMismatchError, assertTenant, signServiceToken, withServiceAuth } from './index';

let priv: string;
let pub: string;

beforeAll(async () => {
  const { privateKey, publicKey } = await generateKeyPair('ES256', { extractable: true });
  priv = await exportPKCS8(privateKey);
  pub = await exportSPKI(publicKey);
});

const route = () =>
  withServiceAuth(
    async (_req, _ctx, auth) => Response.json({ user: auth.userId, tenant: auth.tenantId }),
    { audience: 'workforce', trustedKeys: () => ({ web: pub }), scopes: ['shifts:read'] },
  );

const call = (headers: Record<string, string> = {}) =>
  route()(new Request('http://x/api/v1/shifts', { headers }), {});

describe('withServiceAuth', () => {
  it('401 without a token, problem+json body', async () => {
    const res = await call();
    expect(res.status).toBe(401);
    expect(res.headers.get('content-type')).toBe('application/problem+json');
    expect(await res.json()).toMatchObject({ code: 'UNAUTHENTICATED', status: 401 });
  });

  it('401 for a non-bearer header', async () => {
    expect((await call({ authorization: 'Basic abc' })).status).toBe(401);
  });

  it('403 when the scope is missing', async () => {
    const token = await signServiceToken({
      privateKeyPem: priv, iss: 'web', aud: 'workforce', sub: 'u1', scope: ['other:read'],
    });
    const res = await call({ authorization: `Bearer ${token}` });
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: 'FORBIDDEN' });
  });

  it('passes the verified identity to the handler', async () => {
    const token = await signServiceToken({
      privateKeyPem: priv, iss: 'web', aud: 'workforce', sub: 'u1', tenant: 'r1', scope: ['shifts:read'],
    });
    const res = await call({ authorization: `Bearer ${token}` });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ user: 'u1', tenant: 'r1' });
  });
});

describe('assertTenant', () => {
  const auth = { callerService: 'web', userId: 'u', tenantId: 'r1', scopes: [], tokenId: 't', expiresAt: new Date() };
  it('passes for the same restaurant', () => expect(() => assertTenant(auth, 'r1')).not.toThrow());
  it('throws FORBIDDEN_TENANT for another restaurant or no tenant', () => {
    expect(() => assertTenant(auth, 'r2')).toThrow(TenantMismatchError);
    expect(() => assertTenant({ ...auth, tenantId: null }, 'r1')).toThrow(TenantMismatchError);
  });
});
