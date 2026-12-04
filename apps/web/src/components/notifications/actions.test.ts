import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({
  subscribePush: vi.fn(),
  unsubscribePush: vi.fn(),
  putMyPreferences: vi.fn(),
  revalidatePath: vi.fn(),
}));

vi.mock('next/cache', () => ({ revalidatePath: m.revalidatePath }));
vi.mock('lib/session', () => ({ requireUser: async () => ({ id: 'u1', name: 'Ana R', phoneVerified: true, isPlatformAdmin: false }) }));
vi.mock('server/clients', () => {
  class ServiceError extends Error {
    constructor(readonly code: string) {
      super(code);
    }
  }
  class ServiceUnavailableError extends Error {}
  return {
    ServiceError,
    ServiceUnavailableError,
    workerContext: (userId: string) => ({ userId, scopes: [] }),
    notifications: () => ({ subscribePush: m.subscribePush, unsubscribePush: m.unsubscribePush, putMyPreferences: m.putMyPreferences }),
  };
});

import { ServiceError } from 'server/clients';
import { savePreferencesAction, subscribePushAction, unsubscribePushAction } from './actions';

const serviceError = (code: string): Error => new (ServiceError as unknown as new (code: string) => Error)(code);
const SUB = { endpoint: 'https://push.example.test/send/abc', keys: { p256dh: 'p256', auth: 'auth' } };

function form(values: Record<string, string>, checked: string[] = []): FormData {
  const fd = new FormData();
  for (const c of checked) fd.set(c, 'on');
  for (const [k, v] of Object.entries(values)) fd.set(k, v);
  return fd;
}

describe('notification actions', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    m.subscribePush.mockResolvedValue(undefined);
    m.unsubscribePush.mockResolvedValue(undefined);
    m.putMyPreferences.mockResolvedValue({});
  });

  it('subscribePushAction registers the subscription for the session user', async () => {
    expect(await subscribePushAction(SUB)).toEqual({ ok: true });
    expect(m.subscribePush).toHaveBeenCalledWith({ userId: 'u1', scopes: [] }, SUB);
  });

  it('a malformed subscription is VALIDATION and never reaches the service', async () => {
    expect(await subscribePushAction({ endpoint: 'not a url' })).toEqual({ ok: false, code: 'VALIDATION' });
    expect(m.subscribePush).not.toHaveBeenCalled();
  });

  it('service errors come back as codes only; an outage is UNAVAILABLE', async () => {
    m.subscribePush.mockRejectedValueOnce(serviceError('VALIDATION'));
    expect(await subscribePushAction(SUB)).toEqual({ ok: false, code: 'VALIDATION' });
    m.subscribePush.mockRejectedValueOnce(new Error('connect ECONNREFUSED push.internal:4000'));
    const res = await subscribePushAction(SUB);
    expect(res).toEqual({ ok: false, code: 'UNAVAILABLE' });
    expect(JSON.stringify(res)).not.toContain('ECONNREFUSED');
  });

  it('unsubscribePushAction deletes by endpoint for the session user', async () => {
    expect(await unsubscribePushAction(SUB.endpoint)).toEqual({ ok: true });
    expect(m.unsubscribePush).toHaveBeenCalledWith({ userId: 'u1', scopes: [] }, { endpoint: SUB.endpoint });
  });

  it('savePreferencesAction converts the form to the API body and revalidates the page', async () => {
    const res = await savePreferencesAction(null, form({ EMAIL: 'true', quietFrom: '22:00', quietTo: '07:00' }, ['PUSH']));
    expect(res).toEqual({ ok: true });
    expect(m.putMyPreferences).toHaveBeenCalledWith(
      { userId: 'u1', scopes: [] },
      { channels: { PUSH: true, SMS: false, EMAIL: true }, quietHours: { startMinute: 1320, endMinute: 420 } },
    );
    expect(m.revalidatePath).toHaveBeenCalledWith('/me/notifications');
  });

  it('a half-filled quiet window is VALIDATION and nothing is saved', async () => {
    expect(await savePreferencesAction(null, form({ EMAIL: 'true', quietFrom: '22:00' }))).toEqual({ ok: false, code: 'VALIDATION' });
    expect(m.putMyPreferences).not.toHaveBeenCalled();
  });

  it('a service outage on save is UNAVAILABLE', async () => {
    m.putMyPreferences.mockRejectedValueOnce(new Error('timeout'));
    expect(await savePreferencesAction(null, form({ EMAIL: 'true' }))).toEqual({ ok: false, code: 'UNAVAILABLE' });
    expect(m.revalidatePath).not.toHaveBeenCalled();
  });
});
