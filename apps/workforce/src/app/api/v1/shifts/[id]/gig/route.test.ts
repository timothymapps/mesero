// T1505: /shifts/{id}/gig accepts only Marketplace-issued tokens with shifts:write. A web (Core) token is refused even
// with shifts:write, so an owner cannot turn a shift into a gig without a posting.
import { signServiceToken } from '@mesero/service-auth';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { apiRequest, authFor, expectProblem, makeKeys, withId, type TestKeys } from '../../../../../../test/http-fixtures';

const state = vi.hoisted(() => ({ publicKeys: {} as Record<string, string> }));
vi.mock('../../../../../../lib/env', () => ({ env: () => ({ SERVICE_PUBLIC_KEYS: state.publicKeys }) }));
// The domain is not reached in these cases except the last, where an empty Prisma stub makes it fail on parse first.
vi.mock('../../../../../../lib/deps', () => ({ shiftDeps: () => ({ prisma: {} }) }));

const { POST, DELETE } = await import('./route');

const R = '00000000-0000-4000-8000-0000000000a1';
const U = '00000000-0000-4000-8000-0000000000d1';
const S = '00000000-0000-4000-8000-0000000000f1';

describe('/shifts/{id}/gig', () => {
  let keys: TestKeys;
  let mpPriv: string;

  beforeAll(async () => {
    keys = await makeKeys();
    const mp = await makeKeys();
    mpPriv = mp.priv;
    state.publicKeys = { web: keys.pub, marketplace: mp.pub };
  });

  const mpAuth = async (scope: string[]) => ({
    authorization: `Bearer ${await signServiceToken({ privateKeyPem: mpPriv, iss: 'marketplace', aud: 'workforce', sub: U, tenant: R, scope })}`,
  });

  it('a web token is FORBIDDEN even with shifts:write (POST and DELETE)', async () => {
    const headers = await authFor(keys, U, ['shifts:read', 'shifts:write'], R);
    await expectProblem(await POST(apiRequest('POST', `/shifts/${S}/gig`, { headers, body: { hourlyRateCents: 1500 } }), withId(S)), 403, 'FORBIDDEN');
    await expectProblem(await DELETE(apiRequest('DELETE', `/shifts/${S}/gig`, { headers }), withId(S)), 403, 'FORBIDDEN');
  });

  it('a marketplace token without shifts:write is FORBIDDEN', async () => {
    const res = await POST(apiRequest('POST', `/shifts/${S}/gig`, { headers: await mpAuth(['shifts:read']), body: { hourlyRateCents: 1500 } }), withId(S));
    expect(res.status).toBe(403);
  });

  it('a marketplace token with shifts:write reaches the domain (bad body → 400)', async () => {
    const res = await POST(apiRequest('POST', `/shifts/${S}/gig`, { headers: await mpAuth(['shifts:write']), body: { hourlyRateCents: 0 } }), withId(S));
    await expectProblem(res, 400, 'VALIDATION');
  });
});
