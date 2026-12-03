import { verifyServiceToken } from '@mesero/service-auth';
import { exportPKCS8, exportSPKI, generateKeyPair } from 'jose';
import { describe, expect, it } from 'vitest';
import { OccupiedError } from '../server/shifts/calendar';
import { CalendarHttpError, HttpCalendarClient } from './calendar-http';

const R = '00000000-0000-4000-8000-0000000000a1';
const ACTOR = '00000000-0000-4000-8000-0000000000d1';
const W = '00000000-0000-4000-8000-0000000000e1';

async function setup(reply: (req: Request) => Response | Promise<Response>) {
  const pair = await generateKeyPair('ES256', { extractable: true });
  const pub = await exportSPKI(pair.publicKey);
  const seen: Request[] = [];
  const fakeFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = new Request(input, init);
    seen.push(req.clone());
    return reply(req);
  }) as typeof fetch;
  const client = new HttpCalendarClient({
    baseUrl: 'https://calendar.test/',
    privateKeyPem: await exportPKCS8(pair.privateKey),
    actorUserId: ACTOR,
    tenantId: R,
    fetch: fakeFetch,
  });
  const claims = (req: Request) =>
    verifyServiceToken(req.headers.get('authorization')?.replace(/^Bearer /, ''), {
      audience: 'calendar',
      trustedKeys: { workforce: pub },
      requiredScopes: ['occupancy:reserve'],
    });
  return { client, seen, claims };
}

const input = {
  userId: W,
  restaurantId: R,
  startAt: new Date('2027-03-05T13:00:00Z'),
  endAt: new Date('2027-03-05T17:00:00Z'),
  ttlSeconds: 120,
};

describe('HttpCalendarClient', () => {
  it('reserve: signed token (iss workforce, aud calendar, sub actor, tenant restaurant), body and Idempotency-Key', async () => {
    const { client, seen, claims } = await setup(() =>
      Response.json({ reservationId: 'res-1', expiresAt: '2027-03-01T12:02:00.000Z' }, { status: 201 }),
    );
    const r = await client.reserve({ ...input, replacesReservationId: 'old-1' }, 'key-1');
    expect(r).toEqual({ reservationId: 'res-1', expiresAt: new Date('2027-03-01T12:02:00.000Z') });
    const req = seen[0]!;
    expect(req.method).toBe('POST');
    expect(req.url).toBe('https://calendar.test/api/v1/occupancy/reserve');
    expect(req.headers.get('idempotency-key')).toBe('key-1');
    expect(await req.json()).toEqual({
      userId: W,
      restaurantId: R,
      startAt: '2027-03-05T13:00:00.000Z',
      endAt: '2027-03-05T17:00:00.000Z',
      ttlSeconds: 120,
      replacesReservationId: 'old-1',
    });
    expect(await claims(req)).toMatchObject({ callerService: 'workforce', userId: ACTOR, tenantId: R });
  });

  it('409 OCCUPIED → OccupiedError; any other failure → CalendarHttpError', async () => {
    const occupied = await setup(() =>
      Response.json({ type: 'about:blank', title: 'x', status: 409, code: 'OCCUPIED' }, { status: 409 }),
    );
    await expect(occupied.client.reserve(input, 'k')).rejects.toBeInstanceOf(OccupiedError);
    const conflict = await setup(() => Response.json({ code: 'IDEMPOTENCY_CONFLICT' }, { status: 409 }));
    await expect(conflict.client.reserve(input, 'k')).rejects.toBeInstanceOf(CalendarHttpError);
    const down = await setup(() => new Response('bad gateway', { status: 502 }));
    await expect(down.client.reserve(input, 'k')).rejects.toBeInstanceOf(CalendarHttpError);
    await expect(down.client.commit('r', 's')).rejects.toBeInstanceOf(CalendarHttpError);
    await expect(down.client.release('r')).rejects.toBeInstanceOf(CalendarHttpError);
  });

  it('a malformed success body is rejected, not trusted', async () => {
    const odd = await setup(() => Response.json({ reservationId: 1 }, { status: 201 }));
    await expect(odd.client.reserve(input, 'k')).rejects.toThrow();
  });

  it('commit and release hit the right paths and expect 204', async () => {
    const { client, seen } = await setup(() => new Response(null, { status: 204 }));
    await client.commit('res/1', 'shift-1');
    await client.release('res/1');
    expect(seen.map((r) => `${r.method} ${r.url}`)).toEqual([
      'POST https://calendar.test/api/v1/occupancy/res%2F1/commit',
      'DELETE https://calendar.test/api/v1/occupancy/res%2F1',
    ]);
    expect(await seen[0]!.json()).toEqual({ shiftId: 'shift-1' });
  });
});
