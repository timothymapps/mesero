# @mesero/service-auth

Short-lived service-to-service tokens (ES256 JWT, `typ: service+jwt`, 90 s default, 120 s hard max).

```ts
// caller (e.g. apps/web calling workforce)
const token = await signServiceToken({
  privateKeyPem: env.SERVICE_JWT_PRIVATE_KEY, iss: 'web', aud: 'workforce',
  sub: session.user.id, tenant: restaurantId, scope: ['shifts:write'],
});
await fetch(`${env.WORKFORCE_URL}/api/v1/shifts`, { headers: { authorization: `Bearer ${token}` } });

// callee route handler (apps/workforce)
export const POST = withServiceAuth(async (req, _ctx, auth) => {
  const body = CreateShift.parse(await req.json());
  assertTenant(auth, body.restaurantId); // throws TenantMismatchError (403 FORBIDDEN_TENANT)
  ...
}, { audience: 'workforce', trustedKeys: () => parseTrustedKeys(env.SERVICE_PUBLIC_KEYS), scopes: ['shifts:write'] });
```

Verification rejects: missing/malformed tokens, any algorithm other than ES256 (incl. `none` and HS256 key confusion), unknown issuers, bad signatures, wrong audience, expired tokens, lifetimes over 120 s, tokens issued in the future, a missing `typ`, malformed `scope`/`tenant`, and missing scopes (403).

Keys: `pnpm --filter @mesero/service-auth gen-keys` prints a PKCS#8 private key and SPKI public key. Never commit or paste them.
