import { SignJWT, exportPKCS8, exportSPKI, generateKeyPair, base64url, type CryptoKey } from 'jose';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  MAX_TTL_SECONDS,
  ServiceAuthError,
  parseTrustedKeys,
  signServiceToken,
  verifyServiceToken,
} from './index';

interface Pair {
  priv: string;
  pub: string;
  key: CryptoKey;
}

async function pair(): Promise<Pair> {
  const { privateKey, publicKey } = await generateKeyPair('ES256', { extractable: true });
  return { priv: await exportPKCS8(privateKey), pub: await exportSPKI(publicKey), key: privateKey };
}

let web: Pair;
let other: Pair;
let trustedKeys: Record<string, string>;

beforeAll(async () => {
  web = await pair();
  other = await pair();
  trustedKeys = { web: web.pub };
});

const base = () => ({
  privateKeyPem: web.priv,
  iss: 'web',
  aud: 'workforce',
  sub: 'user-1',
  tenant: 'rest-1',
  scope: ['shifts:read', 'shifts:write'],
});

async function expectCode(p: Promise<unknown>, code: string, status?: number) {
  const err = await p.then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(ServiceAuthError);
  expect((err as ServiceAuthError).code).toBe(code);
  if (status) expect((err as ServiceAuthError).status).toBe(status);
}

describe('signServiceToken', () => {
  it('rejects ttl above the hard maximum', async () => {
    await expect(signServiceToken({ ...base(), ttlSeconds: MAX_TTL_SECONDS + 1 })).rejects.toThrow(
      RangeError,
    );
  });
  it('requires at least one scope and a subject', async () => {
    await expect(signServiceToken({ ...base(), scope: [] })).rejects.toThrow(TypeError);
    await expect(signServiceToken({ ...base(), sub: '' })).rejects.toThrow(TypeError);
  });
});

describe('verifyServiceToken', () => {
  it('accepts a valid token and returns the identity', async () => {
    const token = await signServiceToken(base());
    const v = await verifyServiceToken(token, {
      audience: 'workforce',
      trustedKeys,
      requiredScopes: ['shifts:read'],
    });
    expect(v).toMatchObject({
      callerService: 'web',
      userId: 'user-1',
      tenantId: 'rest-1',
      scopes: ['shifts:read', 'shifts:write'],
    });
    expect(v.tokenId).toMatch(/[0-9a-f-]{36}/);
  });

  it('tenant is null when absent', async () => {
    const v = await verifyServiceToken(await signServiceToken({ ...base(), tenant: undefined }), {
      audience: 'workforce',
      trustedKeys,
    });
    expect(v.tenantId).toBeNull();
  });

  it('rejects a missing token', async () => {
    await expectCode(verifyServiceToken(undefined, { audience: 'workforce', trustedKeys }), 'MISSING_TOKEN', 401);
  });

  it('rejects garbage', async () => {
    await expectCode(verifyServiceToken('a.b.c', { audience: 'workforce', trustedKeys }), 'MALFORMED_TOKEN');
  });

  it('rejects the wrong audience', async () => {
    const token = await signServiceToken(base());
    await expectCode(verifyServiceToken(token, { audience: 'calendar', trustedKeys }), 'WRONG_AUDIENCE', 401);
  });

  it('rejects an expired token', async () => {
    const token = await signServiceToken({ ...base(), ttlSeconds: 10 });
    const later = new Date(Date.now() + 60_000);
    await expectCode(
      verifyServiceToken(token, { audience: 'workforce', trustedKeys, currentDate: later }),
      'EXPIRED',
    );
  });

  it('rejects an unknown issuer', async () => {
    const token = await signServiceToken({ ...base(), privateKeyPem: other.priv, iss: 'payments' });
    await expectCode(verifyServiceToken(token, { audience: 'workforce', trustedKeys }), 'UNKNOWN_ISSUER');
  });

  it('rejects a token signed with another key under a trusted issuer name', async () => {
    const token = await signServiceToken({ ...base(), privateKeyPem: other.priv });
    await expectCode(verifyServiceToken(token, { audience: 'workforce', trustedKeys }), 'BAD_SIGNATURE');
  });

  it('rejects a missing scope with 403', async () => {
    const token = await signServiceToken(base());
    await expectCode(
      verifyServiceToken(token, { audience: 'workforce', trustedKeys, requiredScopes: ['payments:write'] }),
      'MISSING_SCOPE',
      403,
    );
  });

  it('rejects alg "none"', async () => {
    const enc = (o: object) => base64url.encode(JSON.stringify(o));
    const now = Math.floor(Date.now() / 1000);
    const token = `${enc({ alg: 'none', typ: 'service+jwt' })}.${enc({
      iss: 'web',
      aud: 'workforce',
      sub: 'user-1',
      scope: ['shifts:read'],
      iat: now,
      exp: now + 60,
      jti: 'x',
    })}.`;
    await expectCode(verifyServiceToken(token, { audience: 'workforce', trustedKeys }), 'BAD_ALGORITHM');
  });

  it('rejects HS256 signed with the public key (key confusion)', async () => {
    const secret = new TextEncoder().encode(web.pub);
    const token = await new SignJWT({ scope: ['shifts:read'] })
      .setProtectedHeader({ alg: 'HS256', typ: 'service+jwt' })
      .setIssuer('web')
      .setAudience('workforce')
      .setSubject('user-1')
      .setJti('x')
      .setIssuedAt()
      .setExpirationTime('60s')
      .sign(secret);
    await expectCode(verifyServiceToken(token, { audience: 'workforce', trustedKeys }), 'BAD_ALGORITHM');
  });

  it('rejects a long-lived token even when correctly signed', async () => {
    const token = await new SignJWT({ scope: ['shifts:read'] })
      .setProtectedHeader({ alg: 'ES256', typ: 'service+jwt' })
      .setIssuer('web')
      .setAudience('workforce')
      .setSubject('user-1')
      .setJti('x')
      .setIssuedAt()
      .setExpirationTime('1h')
      .sign(web.key);
    await expectCode(verifyServiceToken(token, { audience: 'workforce', trustedKeys }), 'TTL_TOO_LONG');
  });

  it('rejects a token without the service typ header', async () => {
    const token = await new SignJWT({ scope: ['shifts:read'] })
      .setProtectedHeader({ alg: 'ES256' })
      .setIssuer('web')
      .setAudience('workforce')
      .setSubject('user-1')
      .setJti('x')
      .setIssuedAt()
      .setExpirationTime('60s')
      .sign(web.key);
    await expectCode(verifyServiceToken(token, { audience: 'workforce', trustedKeys }), 'INVALID_CLAIMS');
  });

  it('rejects a non-array scope claim', async () => {
    const token = await new SignJWT({ scope: 'shifts:read' })
      .setProtectedHeader({ alg: 'ES256', typ: 'service+jwt' })
      .setIssuer('web')
      .setAudience('workforce')
      .setSubject('user-1')
      .setJti('x')
      .setIssuedAt()
      .setExpirationTime('60s')
      .sign(web.key);
    await expectCode(verifyServiceToken(token, { audience: 'workforce', trustedKeys }), 'INVALID_CLAIMS');
  });

  it('does not treat prototype keys as trusted issuers', async () => {
    for (const iss of ['constructor', 'tostring']) {
      const token = await signServiceToken({ ...base(), iss, privateKeyPem: other.priv });
      await expectCode(verifyServiceToken(token, { audience: 'workforce', trustedKeys }), 'UNKNOWN_ISSUER');
    }
  });
});

describe('parseTrustedKeys', () => {
  it('parses a map and rejects bad input without echoing values', () => {
    expect(parseTrustedKeys(JSON.stringify({ web: web.pub }))).toEqual({ web: web.pub });
    expect(parseTrustedKeys(undefined)).toEqual({});
    expect(() => parseTrustedKeys('{not json')).toThrow('not valid JSON');
    const secretish = 'SECRET-VALUE-123';
    try {
      parseTrustedKeys(JSON.stringify({ web: secretish }));
    } catch (e) {
      expect(String(e)).not.toContain(secretish);
    }
  });
});
