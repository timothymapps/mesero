import { describe, expect, it, vi } from 'vitest';
import { apiRequest, authFor, expectProblem, makeKeys, noParams, tokenFor } from '../test/http-fixtures';
import { CalendarError } from '../server/errors';
import { requireRestaurant, route } from './http';

const state = vi.hoisted(() => ({ publicKeys: {} as Record<string, string> }));
vi.mock('./env', () => ({ env: () => ({ SERVICE_PUBLIC_KEYS: state.publicKeys }) }));

const U = '00000000-0000-4000-8000-0000000000e1';
const R = '00000000-0000-4000-8000-0000000000a1';
const OTHER_R = '00000000-0000-4000-8000-0000000000a2';

describe('calendar route()', async () => {
  const keys = await makeKeys();
  state.publicKeys = { web: keys.pub };

  const echo = route(['availability:read'], async ({ actor }) => Response.json(actor));
  const scoped = route(['occupancy:reserve'], async ({ auth }) => {
    requireRestaurant(auth, R);
    return Response.json({ ok: true });
  });

  it('user-level routes run without a tenant; the actor is the token subject', async () => {
    const res = await echo(apiRequest('GET', '/x', { headers: await authFor(keys, U, ['availability:read']) }), noParams());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ userId: U });
  });

  it('401 without a token, 403 with a missing scope', async () => {
    expect((await echo(apiRequest('GET', '/x'), noParams())).status).toBe(401);
    expect((await echo(apiRequest('GET', '/x', { headers: await authFor(keys, U, ['imports:write']) }), noParams())).status).toBe(403);
  });

  it('401 for a token signed by an untrusted key', async () => {
    const bad = await tokenFor(keys, U, ['availability:read'], undefined, keys.otherPriv);
    expect((await echo(apiRequest('GET', '/x', { headers: { authorization: `Bearer ${bad}` } }), noParams())).status).toBe(401);
  });

  it('requireRestaurant: 403 FORBIDDEN_TENANT without a tenant or with another one; passes with the right one', async () => {
    await expectProblem(await scoped(apiRequest('POST', '/x', { headers: await authFor(keys, U, ['occupancy:reserve']) }), noParams()), 403, 'FORBIDDEN_TENANT');
    await expectProblem(
      await scoped(apiRequest('POST', '/x', { headers: await authFor(keys, U, ['occupancy:reserve'], OTHER_R) }), noParams()),
      403,
      'FORBIDDEN_TENANT',
    );
    expect((await scoped(apiRequest('POST', '/x', { headers: await authFor(keys, U, ['occupancy:reserve'], R) }), noParams())).status).toBe(200);
  });

  it('domain errors map to problem+json; unknown errors are 500 with no detail', async () => {
    const occupied = route(['availability:read'], async () => {
      throw new CalendarError('OCCUPIED');
    });
    const body = await expectProblem(await occupied(apiRequest('POST', '/x', { headers: await authFor(keys, U, ['availability:read']) }), noParams()), 409, 'OCCUPIED');
    expect(body.detail).toBeUndefined();
    const boom = route(['availability:read'], async () => {
      throw new Error('secret internals');
    });
    const b2 = await expectProblem(await boom(apiRequest('POST', '/x', { headers: await authFor(keys, U, ['availability:read']) }), noParams()), 500, 'INTERNAL');
    expect(JSON.stringify(b2)).not.toContain('secret');
  });
});
