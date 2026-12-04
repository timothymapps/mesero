// T609: /shifts/{id}/book accepts only Marketplace-issued tokens with shifts:book. A web (Core) token is refused
// even if it somehow carried the scope.
import { signServiceToken } from '@mesero/service-auth';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { apiRequest, authFor, expectProblem, makeKeys, withId, type TestKeys } from '../../../../../../test/http-fixtures';

const state = vi.hoisted(() => ({ publicKeys: {} as Record<string, string> }));
vi.mock('../../../../../../lib/env', () => ({ env: () => ({ SERVICE_PUBLIC_KEYS: state.publicKeys }) }));
vi.mock('../../../../../../lib/deps', () => ({ shiftDeps: () => ({ prisma: {} }) }));

const { POST } = await import('./route');

const R = '00000000-0000-4000-8000-0000000000a1';
const W = '00000000-0000-4000-8000-0000000000e9';
const S = '00000000-0000-4000-8000-0000000000f1';
const body = { userId: W, displayName: 'Ana R.' };

describe('POST /shifts/{id}/book', () => {
  let keys: TestKeys;
  let mpPriv: string;

  beforeAll(async () => {
    keys = await makeKeys();
    const mp = await makeKeys();
    mpPriv = mp.priv;
    state.publicKeys = { web: keys.pub, marketplace: mp.pub };
  });

  const mpAuth = async (scope: string[]) => ({
    authorization: `Bearer ${await signServiceToken({ privateKeyPem: mpPriv, iss: 'marketplace', aud: 'workforce', sub: W, tenant: R, scope })}`,
  });

  it('a web token is FORBIDDEN even with shifts:book', async () => {
    const res = await POST(apiRequest('POST', `/shifts/${S}/book`, { headers: await authFor(keys, W, ['shifts:book'], R), body }), withId(S));
    await expectProblem(res, 403, 'FORBIDDEN');
  });

  it('a marketplace token without shifts:book is FORBIDDEN', async () => {
    const res = await POST(apiRequest('POST', `/shifts/${S}/book`, { headers: await mpAuth(['shifts:write']), body }), withId(S));
    expect(res.status).toBe(403);
  });

  it('a marketplace token with shifts:book reaches the domain (missing Idempotency-Key → 400)', async () => {
    const res = await POST(apiRequest('POST', `/shifts/${S}/book`, { headers: await mpAuth(['shifts:book']), body }), withId(S));
    await expectProblem(res, 400, 'VALIDATION');
  });
});
