// Marketplace → Workforce gateway (T607) against a fake Workforce: token claims, position lookup/creation (and the
// create race), Idempotency-Key, pass-through of Workforce client errors, outages → UNAVAILABLE.
import { verifyServiceToken } from '@mesero/service-auth';
import { describe, expect, it } from 'vitest';
import { makeKeys } from '../test/http-fixtures';
import { HttpWorkforce, shiftKeyFor } from './workforce-http';

const R = '00000000-0000-4000-8000-0000000000a1';
const U = '00000000-0000-4000-8000-0000000000d1';
const POS = '00000000-0000-4000-8000-0000000000c1';
const SHIFT = {
  id: '00000000-0000-4000-8000-0000000000f1',
  restaurantId: R,
  positionId: POS,
  staffId: null,
  userId: null,
  staffName: null,
  positionCode: 'SERVER',
  startAt: '2027-03-05T22:00:00.000Z',
  endAt: '2027-03-06T03:00:00.000Z',
  status: 'DRAFT',
  source: 'GIG',
  hourlyRateCents: 1500,
  note: null,
  version: 1,
};
const INPUT = { restaurantId: R, positionCode: 'SERVER' as const, startAt: SHIFT.startAt, endAt: SHIFT.endAt, hourlyRateCents: 1500 };
const problem = (status: number, code: string) =>
  new Response(JSON.stringify({ type: 'about:blank', title: code, status, code }), { status, headers: { 'content-type': 'application/problem+json' } });

describe('HttpWorkforce', async () => {
  const keys = await makeKeys();

  function gateway(handler: (req: Request) => Response | Promise<Response>) {
    const seen: Request[] = [];
    const wf = new HttpWorkforce({
      baseUrl: 'https://wf.test/',
      privateKeyPem: keys.priv,
      actorUserId: U,
      tenantId: R,
      fetch: (async (input: RequestInfo | URL, init?: RequestInit) => {
        const req = new Request(input, init);
        seen.push(req.clone());
        return handler(req);
      }) as typeof fetch,
    });
    return { wf, seen };
  }

  it('finds the position, creates the GIG shift with the key; token is iss marketplace, aud workforce, tenant = restaurant', async () => {
    const { wf, seen } = gateway((req) =>
      req.method === 'GET'
        ? Response.json({ items: [{ id: POS, restaurantId: R, code: 'SERVER', name: 'Mesero' }] })
        : Response.json(SHIFT, { status: 201 }),
    );
    await expect(wf.createGigShift(INPUT, 'key-1')).resolves.toEqual({ shiftId: SHIFT.id });
    expect(seen.map((r) => `${r.method} ${new URL(r.url).pathname}${new URL(r.url).search}`)).toEqual([
      `GET /api/v1/positions?restaurantId=${R}`,
      'POST /api/v1/shifts',
    ]);
    expect(seen[1]!.headers.get('idempotency-key')).toBe('key-1');
    expect(await seen[1]!.json()).toEqual({ restaurantId: R, positionId: POS, startAt: SHIFT.startAt, endAt: SHIFT.endAt, source: 'GIG', hourlyRateCents: 1500 });
    const claims = await verifyServiceToken(seen[1]!.headers.get('authorization')!.replace('Bearer ', ''), {
      audience: 'workforce',
      trustedKeys: { marketplace: keys.pub },
    });
    expect(claims).toMatchObject({ callerService: 'marketplace', userId: U, tenantId: R });
    expect(claims.scopes).toEqual(['shifts:read', 'shifts:write']);
  });

  it('creates the position when missing, and re-reads it when another request created it first (409)', async () => {
    let lists = 0;
    const { wf } = gateway((req) => {
      if (req.method === 'GET') {
        lists++;
        return Response.json({ items: lists === 1 ? [] : [{ id: POS, restaurantId: R, code: 'SERVER', name: 'Mesero' }] });
      }
      if (new URL(req.url).pathname.endsWith('/positions')) return problem(409, 'CONFLICT');
      return Response.json(SHIFT, { status: 201 });
    });
    await expect(wf.createGigShift(INPUT, 'k')).resolves.toEqual({ shiftId: SHIFT.id });
    expect(lists).toBe(2);
  });

  it('passes Workforce client error codes through and turns everything else into UNAVAILABLE', async () => {
    const list = () => Response.json({ items: [{ id: POS, restaurantId: R, code: 'SERVER', name: 'Mesero' }] });
    for (const [res, code] of [
      [problem(409, 'IDEMPOTENCY_CONFLICT'), 'IDEMPOTENCY_CONFLICT'],
      [problem(400, 'VALIDATION'), 'VALIDATION'],
      [problem(503, 'UNAVAILABLE'), 'UNAVAILABLE'],
      [problem(500, 'INTERNAL'), 'UNAVAILABLE'],
      [problem(401, 'UNAUTHENTICATED'), 'UNAVAILABLE'],
      [Response.json({ not: 'a shift' }, { status: 201 }), 'UNAVAILABLE'],
      [Response.json({ ...SHIFT, restaurantId: 'someone-else' }, { status: 201 }), 'UNAVAILABLE'],
    ] as const) {
      const { wf } = gateway((req) => (req.method === 'GET' ? list() : res.clone()));
      await expect(wf.createGigShift(INPUT, 'k')).rejects.toMatchObject({ code });
    }
    const down = gateway(() => {
      throw new TypeError('fetch failed');
    });
    await expect(down.wf.createGigShift(INPUT, 'k')).rejects.toMatchObject({ code: 'UNAVAILABLE' });
  });

  it('cancelShift: 200 and 404 are success; a 5xx is UNAVAILABLE', async () => {
    for (const status of [200, 404]) {
      const { wf, seen } = gateway(() => (status === 200 ? Response.json(SHIFT) : problem(404, 'NOT_FOUND')));
      await expect(wf.cancelShift(SHIFT.id)).resolves.toBeUndefined();
      expect(seen[0]!.method).toBe('DELETE');
    }
    const { wf } = gateway(() => problem(503, 'UNAVAILABLE'));
    await expect(wf.cancelShift(SHIFT.id)).rejects.toMatchObject({ code: 'UNAVAILABLE' });
  });

  it('shiftKeyFor is a deterministic UUID-shaped key', () => {
    expect(shiftKeyFor('a')).toBe(shiftKeyFor('a'));
    expect(shiftKeyFor('a')).not.toBe(shiftKeyFor('b'));
    expect(shiftKeyFor('a')).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });
});
