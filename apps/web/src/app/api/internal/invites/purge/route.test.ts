import { describe, expect, it, vi } from 'vitest';

const purge = vi.hoisted(() => vi.fn(async () => ({ expired: 0, scrubbed: 0, deleted: 0 })));
vi.mock('lib/env', () => ({ env: () => ({ CRON_SECRET: 'test-cron-secret' }) }));
vi.mock('lib/db', () => ({ db: () => ({}) }));
vi.mock('../../../../../server/hiring/service', () => ({ purgeInvites: purge }));

const { GET } = await import('./route');
const req = (auth?: string) =>
  new Request('http://localhost/api/internal/invites/purge', auth ? { headers: { authorization: auth } } : {});

describe('/api/internal/invites/purge', () => {
  it.each([undefined, 'Bearer wrong', 'test-cron-secret'])('rejects %s with 401 and does not purge', async (auth) => {
    const res = await GET(req(auth));
    expect(res.status).toBe(401);
    expect(purge).not.toHaveBeenCalled();
  });
  it('runs with the cron secret', async () => {
    const res = await GET(req('Bearer test-cron-secret'));
    expect(res.status).toBe(200);
    expect(purge).toHaveBeenCalledOnce();
  });
});
