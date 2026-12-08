import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ myInbox: vi.fn() }));
vi.mock('server-only', () => ({}));
vi.mock('../clients', () => ({
  notifications: () => ({ myInbox: m.myInbox }),
  workerContext: (userId: string) => ({ userId, scopes: ['notify:send'] }),
}));

import { hasUnreadNotifications, WAIT_MS } from './unread-notifications';

describe('hasUnreadNotifications (T1822, sidebar dot)', () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(() => vi.useRealTimers());

  it('asks for one entry as the user and reads unreadCount', async () => {
    m.myInbox.mockResolvedValue({ items: [], nextCursor: null, unreadCount: 3 });
    expect(await hasUnreadNotifications('u1')).toBe(true);
    expect(m.myInbox).toHaveBeenCalledWith({ userId: 'u1', scopes: ['notify:send'] }, { limit: 1 });
    m.myInbox.mockResolvedValue({ items: [], nextCursor: null, unreadCount: 0 });
    expect(await hasUnreadNotifications('u1')).toBe(false);
  });

  it('a failure or a slow answer is "no dot", never an error', async () => {
    m.myInbox.mockRejectedValue(new Error('down'));
    expect(await hasUnreadNotifications('u1')).toBe(false);

    vi.useFakeTimers();
    m.myInbox.mockReturnValue(new Promise(() => {}));
    const pending = hasUnreadNotifications('u1');
    await vi.advanceTimersByTimeAsync(WAIT_MS);
    expect(await pending).toBe(false);
  });
});
