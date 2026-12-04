// Test helpers for HTTP route tests (Notifications): an ES256 signer for service tokens and request builders.
import { signServiceToken } from '@mesero/service-auth';
import { exportPKCS8, exportSPKI, generateKeyPair } from 'jose';
import { expect } from 'vitest';

export const BASE = 'http://notifications.test/api/v1';

export interface TestKeys {
  priv: string;
  pub: string;
  otherPriv: string;
}

export async function makeKeys(): Promise<TestKeys> {
  const pair = await generateKeyPair('ES256', { extractable: true });
  const other = await generateKeyPair('ES256', { extractable: true });
  return {
    priv: await exportPKCS8(pair.privateKey),
    pub: await exportSPKI(pair.publicKey),
    otherPriv: await exportPKCS8(other.privateKey),
  };
}

/** Token for `userId` with the given scopes; `web` is the issuer the test env trusts. */
export function tokenFor(keys: TestKeys, userId: string, scope: string[], tenant?: string, signWith = keys.priv) {
  return signServiceToken({
    privateKeyPem: signWith,
    iss: 'web',
    aud: 'notifications',
    sub: userId,
    scope,
    ...(tenant ? { tenant } : {}),
  });
}

export async function authFor(keys: TestKeys, userId: string, scope: string[], tenant?: string) {
  return { authorization: `Bearer ${await tokenFor(keys, userId, scope, tenant)}` };
}

export function apiRequest(
  method: string,
  path: string,
  opts: { headers?: Record<string, string>; body?: unknown } = {},
): Request {
  const headers: Record<string, string> = { ...(opts.headers ?? {}) };
  let body: string | undefined;
  if (opts.body !== undefined) {
    body = JSON.stringify(opts.body);
    headers['content-type'] = 'application/json';
  }
  return new Request(`${BASE}${path}`, { method, headers, body });
}

export const noParams = () => ({ params: Promise.resolve({}) });
export const withId = (id: string) => ({ params: Promise.resolve({ id }) });

export async function expectProblem(res: Response, status: number, code: string): Promise<Record<string, unknown>> {
  expect(res.status).toBe(status);
  expect(res.headers.get('content-type')).toBe('application/problem+json');
  const body = (await res.json()) as Record<string, unknown>;
  expect(body).toMatchObject({ status, code });
  return body;
}
