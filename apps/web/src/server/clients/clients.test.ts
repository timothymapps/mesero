// T500: service clients against a fake server. Token claims, scopes per role, contract validation,
// problem+json → ServiceError, timeouts/5xx → ServiceUnavailableError, GET-only retry, x-request-id.
import { verifyServiceToken } from '@mesero/service-auth';
import { exportPKCS8, exportSPKI, generateKeyPair } from 'jose';
import { beforeAll, describe, expect, it } from 'vitest';
import { restaurantContext, restaurantScopes, workerContext } from './actor';
import { calendarClient } from './calendar';
import { ServiceError, ServiceUnavailableError } from './http';
import { marketplaceClient } from './marketplace';
import { workforceClient } from './workforce';

const R = '00000000-0000-4000-8000-0000000000a1';
const U = '00000000-0000-4000-8000-0000000000d1';
const SHIFT = {
  id: '00000000-0000-4000-8000-0000000000f1',
  restaurantId: R,
  positionId: '00000000-0000-4000-8000-0000000000c1',
  staffId: null,
  userId: null,
  staffName: null,
  positionCode: 'SERVER',
  startAt: '2027-03-05T13:00:00.000Z',
  endAt: '2027-03-05T17:00:00.000Z',
  status: 'DRAFT',
  source: 'SCHEDULE',
  hourlyRateCents: null,
  note: null,
  version: 1,
};

let priv = '';
let pub = '';
beforeAll(async () => {
  const pair = await generateKeyPair('ES256', { extractable: true });
  priv = await exportPKCS8(pair.privateKey);
  pub = await exportSPKI(pair.publicKey);
});

function fakeServer(handler: (req: Request, n: number) => Response | Promise<Response>) {
  const seen: Request[] = [];
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = new Request(input, init);
    seen.push(req.clone());
    return handler(req, seen.length);
  }) as typeof fetch;
  return { seen, fetchImpl };
}

const claims = (req: Request, audience: string) =>
  verifyServiceToken(req.headers.get('authorization')?.replace(/^Bearer /, ''), { audience, trustedKeys: { web: pub } });

const problem = (status: number, code: string, extra: Record<string, unknown> = {}) =>
  new Response(JSON.stringify({ type: 'about:blank', title: code, status, code, ...extra }), {
    status,
    headers: { 'content-type': 'application/problem+json' },
  });

describe('scopes per role (Workforce authorizes from scopes alone)', () => {
  it('only owners and managers get shifts:write and hours:read', () => {
    expect(restaurantScopes('OWNER')).toContain('shifts:write');
    expect(restaurantScopes('MANAGER')).toContain('shifts:write');
    expect(restaurantScopes('STAFF')).not.toContain('shifts:write');
    expect(restaurantScopes('STAFF')).not.toContain('hours:read');
    expect(restaurantScopes('STAFF')).toEqual(['shifts:read', 'staff:read']);
    expect(restaurantScopes('OWNER')).toContain('search:read');
    expect(restaurantScopes('MANAGER')).toContain('search:read');
    expect(restaurantScopes('STAFF')).not.toContain('search:read');
    expect(workerContext(U).scopes).not.toContain('search:read');
  });
  it('worker context has no tenant', () => {
    expect(workerContext(U).tenantId).toBeUndefined();
  });
});

describe('workforce client', () => {
  it('mints a token per call: iss web, aud workforce, sub = acting user, tenant = restaurant, role scopes; forwards x-request-id', async () => {
    const s = fakeServer(() => Response.json({ items: [SHIFT], nextCursor: null }));
    const wf = workforceClient({ baseUrl: 'https://wf.test/', privateKeyPem: priv, fetch: s.fetchImpl });
    const ctx = restaurantContext({ userId: U, restaurantId: R, role: 'MANAGER' }, 'req-12345678');
    const page = await wf.listShifts(ctx, { restaurantId: R, from: SHIFT.startAt, to: SHIFT.endAt, open: true });
    expect(page.items[0]!.id).toBe(SHIFT.id);
    const req = s.seen[0]!;
    expect(req.url).toBe(
      `https://wf.test/api/v1/shifts?restaurantId=${R}&from=${encodeURIComponent(SHIFT.startAt)}&to=${encodeURIComponent(SHIFT.endAt)}&open=true`,
    );
    expect(req.headers.get('x-request-id')).toBe('req-12345678');
    const t = await claims(req, 'workforce');
    expect(t).toMatchObject({ callerService: 'web', userId: U, tenantId: R });
    expect(t.scopes.sort()).toEqual([...restaurantScopes('MANAGER')].sort());
  });

  it('sends Idempotency-Key and JSON on writes', async () => {
    const s = fakeServer(() => Response.json(SHIFT, { status: 201 }));
    const wf = workforceClient({ baseUrl: 'https://wf.test', privateKeyPem: priv, fetch: s.fetchImpl });
    const ctx = restaurantContext({ userId: U, restaurantId: R, role: 'OWNER' });
    await wf.createShift(ctx, { restaurantId: R, positionId: SHIFT.positionId, startAt: SHIFT.startAt, endAt: SHIFT.endAt }, 'k-1');
    const req = s.seen[0]!;
    expect(req.method).toBe('POST');
    expect(req.headers.get('idempotency-key')).toBe('k-1');
    expect(req.headers.get('content-type')).toBe('application/json');
    expect(await req.json()).toMatchObject({ restaurantId: R });
  });

  it('problem+json becomes a ServiceError with the contract code, detail and fields', async () => {
    const s = fakeServer(() => problem(409, 'SHIFT_OVERLAP', { detail: 'x', fields: { staffId: 'busy' } }));
    const wf = workforceClient({ baseUrl: 'https://wf.test', privateKeyPem: priv, fetch: s.fetchImpl });
    const err = await wf
      .assignShift(restaurantContext({ userId: U, restaurantId: R, role: 'OWNER' }), SHIFT.id, { version: 1, staffId: R }, 'k')
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ServiceError);
    expect(err).toMatchObject({ service: 'workforce', status: 409, code: 'SHIFT_OVERLAP', fields: { staffId: 'busy' } });
  });

  it('a response that breaks its contract is not passed on', async () => {
    const s = fakeServer(() => Response.json({ ...SHIFT, version: 'one' }));
    const wf = workforceClient({ baseUrl: 'https://wf.test', privateKeyPem: priv, fetch: s.fetchImpl });
    await expect(wf.getShift(restaurantContext({ userId: U, restaurantId: R, role: 'STAFF' }), SHIFT.id)).rejects.toBeInstanceOf(
      ServiceUnavailableError,
    );
  });

  it('GETs are retried once on 503; writes are never retried', async () => {
    const get = fakeServer((_r, n) => (n === 1 ? problem(503, 'UNAVAILABLE') : Response.json(SHIFT)));
    const wf = workforceClient({ baseUrl: 'https://wf.test', privateKeyPem: priv, fetch: get.fetchImpl });
    const ctx = restaurantContext({ userId: U, restaurantId: R, role: 'OWNER' });
    expect((await wf.getShift(ctx, SHIFT.id)).id).toBe(SHIFT.id);
    expect(get.seen).toHaveLength(2);

    const post = fakeServer(() => new Response('bad gateway', { status: 502 }));
    const wf2 = workforceClient({ baseUrl: 'https://wf.test', privateKeyPem: priv, fetch: post.fetchImpl });
    await expect(wf2.cancelShift(ctx, SHIFT.id)).rejects.toBeInstanceOf(ServiceUnavailableError);
    expect(post.seen).toHaveLength(1);
  });

  it('a problem response with a 503 and the UNAVAILABLE code is a ServiceError the caller can show', async () => {
    const s = fakeServer(() => problem(503, 'UNAVAILABLE'));
    const wf = workforceClient({ baseUrl: 'https://wf.test', privateKeyPem: priv, fetch: s.fetchImpl });
    const err = await wf
      .assignShift(restaurantContext({ userId: U, restaurantId: R, role: 'OWNER' }), SHIFT.id, { version: 1, staffId: R }, 'k')
      .catch((e: unknown) => e);
    expect(err).toMatchObject({ code: 'UNAVAILABLE', status: 503 });
  });

  it('times out after the configured timeout', async () => {
    const hang = (async (_i: RequestInfo | URL, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new DOMException('timed out', 'TimeoutError')));
      })) as typeof fetch;
    const wf = workforceClient({ baseUrl: 'https://wf.test', privateKeyPem: priv, fetch: hang, timeoutMs: 30 });
    await expect(wf.cancelShift(restaurantContext({ userId: U, restaurantId: R, role: 'OWNER' }), SHIFT.id)).rejects.toBeInstanceOf(
      ServiceUnavailableError,
    );
  });

  it('not configured (no URL or no key) → ServiceUnavailableError without any request', async () => {
    const s = fakeServer(() => Response.json(SHIFT));
    const ctx = restaurantContext({ userId: U, restaurantId: R, role: 'OWNER' });
    await expect(workforceClient({ baseUrl: undefined, privateKeyPem: priv, fetch: s.fetchImpl }).getShift(ctx, 'x')).rejects.toBeInstanceOf(
      ServiceUnavailableError,
    );
    await expect(workforceClient({ baseUrl: 'https://wf.test', privateKeyPem: undefined, fetch: s.fetchImpl }).getShift(ctx, 'x')).rejects.toBeInstanceOf(
      ServiceUnavailableError,
    );
    expect(s.seen).toHaveLength(0);
  });
});

describe('calendar client', () => {
  it('worker calls are user-level (no tenant) with worker scopes; 204 endpoints resolve to undefined', async () => {
    const s = fakeServer(() => new Response(null, { status: 204 }));
    const cal = calendarClient({ baseUrl: 'https://cal.test', privateKeyPem: priv, fetch: s.fetchImpl });
    await expect(cal.share(workerContext(U), R)).resolves.toBeUndefined();
    const t = await claims(s.seen[0]!, 'calendar');
    expect(t.tenantId).toBeNull();
    expect(t.scopes).toContain('availability:write');
    expect(s.seen[0]!.url).toBe(`https://cal.test/api/v1/availability/shares/${R}`);
  });

  it('uploads the .ics as multipart field "file"', async () => {
    const s = fakeServer(() => Response.json({ blockCount: 0, rangeStart: null, rangeEnd: null }));
    const cal = calendarClient({ baseUrl: 'https://cal.test', privateKeyPem: priv, fetch: s.fetchImpl });
    await cal.importIcs(workerContext(U), new Blob(['BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n'], { type: 'text/calendar' }));
    const form = await s.seen[0]!.formData();
    expect(form.get('file')).toBeInstanceOf(Blob);
  });

  it('restaurant-side availability read carries the tenant and freeOnly as a string', async () => {
    const s = fakeServer(() => Response.json({ windows: [] }));
    const cal = calendarClient({ baseUrl: 'https://cal.test', privateKeyPem: priv, fetch: s.fetchImpl });
    const ctx = restaurantContext({ userId: U, restaurantId: R, role: 'MANAGER' });
    await cal.availability(ctx, { userId: U, restaurantId: R, from: SHIFT.startAt, to: SHIFT.endAt, freeOnly: true });
    expect(new URL(s.seen[0]!.url).searchParams.get('freeOnly')).toBe('true');
    expect((await claims(s.seen[0]!, 'calendar')).tenantId).toBe(R);
  });
});

describe('marketplace client', () => {
  const PROFILE = {
    userId: U,
    firstName: 'Ana',
    lastInitial: 'R',
    bio: null,
    photoUrl: null,
    positions: ['SERVER'],
    townCodes: ['SAN_JUAN'],
    preferredDays: [5, 6],
    preferredBands: ['DINNER'],
    maxHoursPerWeek: 30,
    minHourlyCents: 1200,
    minShiftMinutes: null,
    maxShiftMinutes: null,
    discoverable: false,
    phoneVerified: true,
    ratingAvg: null,
    ratingCount: 0,
  };

  it('profile calls are user-level with profile scopes against aud marketplace', async () => {
    const s = fakeServer(() => Response.json(PROFILE));
    const mp = marketplaceClient({ baseUrl: 'https://mp.test', privateKeyPem: priv, fetch: s.fetchImpl });
    await expect(mp.myProfile(workerContext(U))).resolves.toEqual(PROFILE);
    const t = await claims(s.seen[0]!, 'marketplace');
    expect(t.tenantId).toBeNull();
    expect(t.userId).toBe(U);
    expect(t.scopes).toEqual(expect.arrayContaining(['profile:read', 'profile:write']));
    expect(s.seen[0]!.url).toBe('https://mp.test/api/v1/profile/me');
  });

  it('putMyProfile sends the body as JSON with PUT', async () => {
    const s = fakeServer(() => Response.json(PROFILE));
    const mp = marketplaceClient({ baseUrl: 'https://mp.test', privateKeyPem: priv, fetch: s.fetchImpl });
    const body: Record<string, unknown> = { ...PROFILE };
    for (const k of ['userId', 'phoneVerified', 'ratingAvg', 'ratingCount']) delete body[k];
    await mp.putMyProfile(workerContext(U), body as never);
    expect(s.seen[0]!.method).toBe('PUT');
    expect(await s.seen[0]!.json()).toEqual(body);
  });

  it('a 404 before the first PUT is a ServiceError NOT_FOUND', async () => {
    const s = fakeServer(() => problem(404, 'NOT_FOUND'));
    const mp = marketplaceClient({ baseUrl: 'https://mp.test', privateKeyPem: priv, fetch: s.fetchImpl });
    await expect(mp.myProfile(workerContext(U))).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' });
  });
});
