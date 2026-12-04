// Inbound events route (T601): fails closed without a valid QStash signature or without signing keys.
import { describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ keys: true }));
vi.mock('../../../../lib/env', () => ({
  env: () => ({
    ...(state.keys ? { QSTASH_CURRENT_SIGNING_KEY: 'current-test-key', QSTASH_NEXT_SIGNING_KEY: 'next-test-key' } : {}),
    APP_URL: 'https://marketplace.test',
  }),
}));
const handled = vi.hoisted(() => ({ calls: 0 }));
vi.mock('../../../../server/events/consumer', () => ({
  handleEvent: async () => {
    handled.calls++;
    return 'processed';
  },
}));
vi.mock('../../../../lib/db', () => ({ db: () => ({}) }));

const { POST } = await import('./route');

const post = (headers: Record<string, string> = {}) =>
  POST(
    new Request('https://marketplace.test/api/internal/events', {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify({ type: 'workforce.shift.assigned' }),
    }),
  );

describe('POST /api/internal/events', () => {
  it('401 without a signature, with a forged one, and when the signing keys are not configured', async () => {
    expect((await post()).status).toBe(401);
    expect((await post({ 'upstash-signature': 'forged.jwt.value' })).status).toBe(401);
    state.keys = false;
    expect((await post({ 'upstash-signature': 'forged.jwt.value' })).status).toBe(401);
    expect(handled.calls).toBe(0);
  });
});
