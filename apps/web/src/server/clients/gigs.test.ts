// T608: the public gig client against a fake fetch. No token is ever sent; each status maps to one code; the query
// string carries only the filters that are set; contract failures are UNAVAILABLE.
import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import { gigsQueryString, getGig, listGigs, visitorIpOf } from './gigs';

const BASE = 'https://marketplace.test';

const GIG = {
  id: '00000000-0000-4000-8000-0000000000e1',
  restaurant: {
    id: '00000000-0000-4000-8000-0000000000a1',
    name: 'La Fonda',
    slug: 'la-fonda',
    townCode: 'SAN_JUAN',
    logoUrl: null,
    ratingAvg: null,
    tipPolicy: 'POOLED',
    tipNote: null,
    cuisineTypes: ['MARISCOS'],
  },
  positionCode: 'SERVER',
  startAt: '2027-03-05T17:00:00.000Z',
  endAt: '2027-03-05T21:00:00.000Z',
  hourlyRateCents: 1500,
  estimatedPayCents: 6000,
  tipPolicy: 'POOLED',
  tipNote: null,
  note: null,
  status: 'OPEN',
};

function fakeFetch(respond: (url: string, init: RequestInit) => Response | Promise<Response>) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init: init ?? {} });
    return respond(url, init ?? {});
  }) as typeof fetch;
  return { calls, fetchImpl };
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

describe('gigs client', () => {
  it('without a client IP sends no authorization and no IP header', async () => {
    const { calls, fetchImpl } = fakeFetch(() => json(200, [GIG]));
    await listGigs({}, { baseUrl: BASE, fetch: fetchImpl, proxyToken: async () => 'tok' });
    const headers = new Headers(calls[0]!.init.headers);
    expect(headers.has('authorization')).toBe(false);
    expect(headers.has('x-mesero-client-ip')).toBe(false);
  });

  it('sends the visitor IP only together with the proxy token; no token → neither', async () => {
    const { calls, fetchImpl } = fakeFetch(() => json(200, [GIG]));
    await listGigs({}, { baseUrl: BASE, fetch: fetchImpl, clientIp: '203.0.113.7', proxyToken: async () => 'tok' });
    await getGig(GIG.id, { baseUrl: BASE, fetch: fetchImpl, clientIp: '203.0.113.7', proxyToken: async () => undefined });
    const first = new Headers(calls[0]!.init.headers);
    expect(first.get('authorization')).toBe('Bearer tok');
    expect(first.get('x-mesero-client-ip')).toBe('203.0.113.7');
    const second = new Headers(calls[1]!.init.headers);
    expect(second.has('authorization')).toBe(false);
    expect(second.has('x-mesero-client-ip')).toBe(false);
  });

  it('visitorIpOf prefers x-real-ip, then the first x-forwarded-for hop', () => {
    expect(visitorIpOf(new Headers({ 'x-real-ip': '1.1.1.1', 'x-forwarded-for': '2.2.2.2' }))).toBe('1.1.1.1');
    expect(visitorIpOf(new Headers({ 'x-forwarded-for': '2.2.2.2, 10.0.0.1' }))).toBe('2.2.2.2');
    expect(visitorIpOf(new Headers())).toBeUndefined();
  });

  it('sends the revalidate hint and a timeout signal', async () => {
    const { calls, fetchImpl } = fakeFetch(() => json(200, []));
    await listGigs({}, { baseUrl: BASE, fetch: fetchImpl });
    expect(calls[0]?.init).toMatchObject({ next: { revalidate: 30 } });
    expect(calls[0]?.init.signal).toBeDefined();
  });

  it('builds the query string from the set filters only', () => {
    expect(gigsQueryString({})).toBe('');
    expect(
      gigsQueryString({
        townCode: 'SAN_JUAN',
        positionCode: 'SERVER',
        from: '2027-03-05T04:00:00.000Z',
        to: '2027-03-06T04:00:00.000Z',
        minRateCents: 1550,
      }),
    ).toBe('townCode=SAN_JUAN&positionCode=SERVER&from=2027-03-05T04%3A00%3A00.000Z&to=2027-03-06T04%3A00%3A00.000Z&minRateCents=1550');
    expect(gigsQueryString({ positionCode: 'COOK' })).toBe('positionCode=COOK');
  });

  it('requests the list path with only the set filters', async () => {
    const { calls, fetchImpl } = fakeFetch(() => json(200, []));
    await listGigs({ townCode: 'BAYAMON' }, { baseUrl: BASE, fetch: fetchImpl });
    expect(calls[0]?.url).toBe(`${BASE}/api/v1/gigs?townCode=BAYAMON`);
    await listGigs({}, { baseUrl: BASE, fetch: fetchImpl });
    expect(calls[1]?.url).toBe(`${BASE}/api/v1/gigs`);
  });

  it('returns validated gigs for a 200 list', async () => {
    const { fetchImpl } = fakeFetch(() => json(200, [GIG]));
    const res = await listGigs({}, { baseUrl: BASE, fetch: fetchImpl });
    expect(res).toEqual({ ok: true, data: [GIG] });
  });

  it('returns a validated gig for a 200 detail', async () => {
    const { calls, fetchImpl } = fakeFetch(() => json(200, GIG));
    const res = await getGig(GIG.id, { baseUrl: BASE, fetch: fetchImpl });
    expect(res).toEqual({ ok: true, data: GIG });
    expect(calls[0]?.url).toBe(`${BASE}/api/v1/gigs/${GIG.id}`);
  });

  it.each([
    [404, 'NOT_FOUND'],
    [400, 'VALIDATION'],
    [429, 'RATE_LIMITED'],
    [500, 'UNAVAILABLE'],
    [503, 'UNAVAILABLE'],
  ] as const)('maps status %i to %s', async (status, code) => {
    const { fetchImpl } = fakeFetch(() => json(status, { code: 'X' }));
    expect(await listGigs({}, { baseUrl: BASE, fetch: fetchImpl })).toEqual({ ok: false, code });
    expect(await getGig(GIG.id, { baseUrl: BASE, fetch: fetchImpl })).toEqual({ ok: false, code });
  });

  it('maps a network error or a timeout to UNAVAILABLE', async () => {
    const failing = (async () => {
      throw new TypeError('fetch failed');
    }) as unknown as typeof fetch;
    expect(await listGigs({}, { baseUrl: BASE, fetch: failing })).toEqual({ ok: false, code: 'UNAVAILABLE' });

    const slow = ((_url: string, init: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init.signal?.addEventListener('abort', () => reject(new DOMException('timed out', 'TimeoutError')));
      })) as unknown as typeof fetch;
    expect(await listGigs({}, { baseUrl: BASE, fetch: slow, timeoutMs: 1 })).toEqual({ ok: false, code: 'UNAVAILABLE' });
  });

  it('maps a response that breaks its contract to UNAVAILABLE', async () => {
    const { fetchImpl } = fakeFetch(() => json(200, [{ id: 'x', surprise: true }]));
    expect(await listGigs({}, { baseUrl: BASE, fetch: fetchImpl })).toEqual({ ok: false, code: 'UNAVAILABLE' });
    const { fetchImpl: detail } = fakeFetch(() => json(200, { not: 'a gig' }));
    expect(await getGig(GIG.id, { baseUrl: BASE, fetch: detail })).toEqual({ ok: false, code: 'UNAVAILABLE' });
  });

  it('is UNAVAILABLE without a base URL and never calls fetch', async () => {
    const { calls, fetchImpl } = fakeFetch(() => json(200, []));
    expect(await listGigs({}, { baseUrl: '', fetch: fetchImpl })).toEqual({ ok: false, code: 'UNAVAILABLE' });
    expect(calls).toHaveLength(0);
  });
});
