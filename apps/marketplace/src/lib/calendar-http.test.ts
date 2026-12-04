import { verifyServiceToken } from '@mesero/service-auth';
import { describe, expect, it } from 'vitest';
import { makeKeys } from '../test/http-fixtures';
import { CalendarUnavailableError, FakeOccupancy, HttpCalendar } from './calendar-http';

const U = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const S = new Date('2027-03-05T22:00:00.000Z');
const E = new Date('2027-03-06T03:00:00.000Z');

describe('HttpCalendar.freeMany', async () => {
  const keys = await makeKeys();

  it('chunks by 50, keeps order, token is marketplace → calendar occupancy:read without tenant', async () => {
    const bodies: { items: { userId: string }[] }[] = [];
    let auth = '';
    const cal = new HttpCalendar({
      baseUrl: 'https://cal.test/',
      privateKeyPem: keys.priv,
      actorUserId: 'system',
      fetch: (async (_u: RequestInfo | URL, init?: RequestInit) => {
        auth = new Headers(init!.headers).get('authorization')!;
        const b = JSON.parse(init!.body as string) as { items: { userId: string }[] };
        bodies.push(b);
        return Response.json(b.items.map((it, i) => ({ userId: it.userId, free: i % 2 === 0 })));
      }) as typeof fetch,
    });
    const pairs = Array.from({ length: 120 }, (_, i) => ({ userId: U(i), startAt: S, endAt: E }));
    const free = await cal.freeMany(pairs);
    expect(bodies.map((b) => b.items.length)).toEqual([50, 50, 20]);
    expect(free.slice(0, 4)).toEqual([true, false, true, false]);
    expect(free).toHaveLength(120);
    const claims = await verifyServiceToken(auth.replace('Bearer ', ''), { audience: 'calendar', trustedKeys: { marketplace: keys.pub } });
    expect(claims).toMatchObject({ callerService: 'marketplace', scopes: ['occupancy:read'] });
    expect(claims.tenantId ?? null).toBeNull();
  });

  it('non-200, wrong length, wrong order or network failure → CalendarUnavailableError', async () => {
    const pairs = [{ userId: U(1), startAt: S, endAt: E }, { userId: U(2), startAt: S, endAt: E }];
    for (const respond of [
      () => new Response(null, { status: 503 }),
      () => Response.json([{ userId: U(1), free: true }]),
      () => Response.json([{ userId: U(2), free: true }, { userId: U(1), free: true }]),
      () => {
        throw new TypeError('fetch failed');
      },
    ]) {
      const cal = new HttpCalendar({ baseUrl: 'https://cal.test', privateKeyPem: keys.priv, actorUserId: 'system', fetch: (async () => respond()) as typeof fetch });
      await expect(cal.freeMany(pairs)).rejects.toBeInstanceOf(CalendarUnavailableError);
    }
  });

  it('FakeOccupancy: overlap → busy', async () => {
    const f = new FakeOccupancy([{ userId: U(1), startAt: S, endAt: E }]);
    expect(await f.freeMany([{ userId: U(1), startAt: E, endAt: new Date(E.getTime() + 1) }, { userId: U(1), startAt: S, endAt: E }, { userId: U(2), startAt: S, endAt: E }])).toEqual([true, false, true]);
  });
});
