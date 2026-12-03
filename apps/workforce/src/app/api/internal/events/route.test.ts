// Inbound events route (T304): fails closed without a QStash signature.
import { describe, expect, it, vi } from 'vitest';
import { POST } from './route';

vi.mock('../../../../lib/env', () => ({
  env: () => ({
    QSTASH_CURRENT_SIGNING_KEY: 'current-test-key',
    QSTASH_NEXT_SIGNING_KEY: 'next-test-key',
    APP_URL: 'https://workforce.test',
  }),
}));

describe('POST /api/internal/events', () => {
  it('401 without an upstash-signature header, before any event is read', async () => {
    const res = await POST(
      new Request('https://workforce.test/api/internal/events', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ type: 'core.membership.activated' }),
      }),
    );
    expect(res.status).toBe(401);
    expect(await res.json()).toMatchObject({ code: 'UNAUTHENTICATED' });
  });
});
