// T500: service clients against a fake server. Token claims, scopes per role, contract validation,
// problem+json → ServiceError, timeouts/5xx → ServiceUnavailableError, GET-only retry, x-request-id.
import { verifyServiceToken } from '@mesero/service-auth';
import { exportPKCS8, exportSPKI, generateKeyPair } from 'jose';
import { beforeAll, describe, expect, it } from 'vitest';
import { restaurantContext, restaurantScopes, workerContext } from './actor';
import { calendarClient } from './calendar';
import { ServiceError, ServiceUnavailableError } from './http';
import { marketplaceClient } from './marketplace';
import { notificationsClient } from './notifications';
import { paymentsClient } from './payments';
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
    expect(restaurantScopes('OWNER')).toEqual(expect.arrayContaining(['postings:read', 'postings:write']));
    expect(restaurantScopes('STAFF').some((s) => s.startsWith('postings:'))).toBe(false);
    expect(workerContext(U).scopes.some((s) => s.startsWith('postings:'))).toBe(false);
    expect(workerContext(U).scopes).toEqual(expect.arrayContaining(['offers:read', 'offers:write', 'matches:read']));
    expect(restaurantScopes('MANAGER')).toEqual(expect.arrayContaining(['offers:read', 'offers:write', 'matches:read']));
    expect(restaurantScopes('STAFF').some((s) => s.startsWith('offers:') || s.startsWith('matches:') || s.startsWith('ratings:'))).toBe(false);
    expect(workerContext(U).scopes).not.toContain('matches:write');
    // Notification preferences are the user's own; restaurants never get notify:send.
    expect(workerContext(U).scopes).toContain('notify:send');
    expect(restaurantScopes('OWNER')).not.toContain('notify:send');
    // Only Marketplace may book a gig shift.
    expect([...restaurantScopes('OWNER'), ...workerContext(U).scopes]).not.toContain('shifts:book');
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

  it('listPositions sends includeArchived only when asked; updatePosition PATCHes /positions/{id} (T1000)', async () => {
    const POS = { id: SHIFT.positionId, restaurantId: R, code: 'SERVER', name: 'Mesero', archived: true };
    const s = fakeServer((req) => (req.method === 'GET' ? Response.json({ items: [POS] }) : Response.json(POS)));
    const wf = workforceClient({ baseUrl: 'https://wf.test', privateKeyPem: priv, fetch: s.fetchImpl });
    const ctx = restaurantContext({ userId: U, restaurantId: R, role: 'OWNER' });
    await wf.listPositions(ctx, { restaurantId: R });
    await wf.listPositions(ctx, { restaurantId: R, includeArchived: true });
    expect(new URL(s.seen[0]!.url).searchParams.has('includeArchived')).toBe(false);
    expect(new URL(s.seen[1]!.url).searchParams.get('includeArchived')).toBe('true');

    expect(await wf.updatePosition(ctx, POS.id, { archived: true })).toEqual(POS);
    const req = s.seen[2]!;
    expect(req.method).toBe('PATCH');
    expect(new URL(req.url).pathname).toBe(`/api/v1/positions/${POS.id}`);
    expect(await req.json()).toEqual({ archived: true });
    expect((await claims(req, 'workforce')).scopes).toContain('shifts:write');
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

  it('teamAvailability POSTs the people and range with the tenant and availability:read (T1600)', async () => {
    const s = fakeServer(() => Response.json({ people: [{ userId: U, shared: false, windows: [], busy: [] }] }));
    const cal = calendarClient({ baseUrl: 'https://cal.test', privateKeyPem: priv, fetch: s.fetchImpl });
    const ctx = restaurantContext({ userId: U, restaurantId: R, role: 'OWNER' });
    const body = { restaurantId: R, userIds: [U], startAt: SHIFT.startAt, endAt: SHIFT.endAt };
    const res = await cal.teamAvailability(ctx, body);
    expect(res.people[0]!.shared).toBe(false);
    expect(s.seen[0]!.method).toBe('POST');
    expect(s.seen[0]!.url).toBe('https://cal.test/api/v1/availability/team');
    expect(await s.seen[0]!.json()).toEqual(body);
    const c = await claims(s.seen[0]!, 'calendar');
    expect(c.tenantId).toBe(R);
    expect(c.scopes).toContain('availability:read');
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
    cuisineTypes: ['CRIOLLA'],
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

  it("listOffers/listMatches keep the worker card (T1100) and read an older response without it as null", async () => {
    const offer = { id: U, postingId: U, kind: 'APPLICATION', restaurantId: R, workerUserId: U, status: 'APPLIED', hourlyRateCents: 1500, tipPolicy: 'POOLED', message: null, expiresAt: SHIFT.startAt };
    const worker = { userId: U, firstName: 'Ana', lastInitial: 'R', photoUrl: 'https://lh3.googleusercontent.com/a/x', positions: ['SERVER'], cuisineTypes: [], ratingAvg: 4.8, ratingCount: 12 };
    const match = { id: U, offerId: U, postingId: U, restaurantId: R, workerUserId: U, shiftId: null, status: 'CONFIRMED', startAt: SHIFT.startAt, endAt: SHIFT.endAt, hourlyRateCents: 1500 };
    const s = fakeServer((_req, n) => Response.json(n === 1 ? [{ ...offer, worker }, offer] : [{ ...match, worker: { ...worker, phoneE164: '+17875550100' } }]));
    const mp = marketplaceClient({ baseUrl: 'https://mp.test', privateKeyPem: priv, fetch: s.fetchImpl });
    const ctx = restaurantContext({ userId: U, restaurantId: R, role: 'OWNER' });
    const offers = await mp.listOffers(ctx, { role: 'restaurant' });
    expect(offers.map((o) => o.worker)).toEqual([worker, null]);
    const matches = await mp.listMatches(ctx, { role: 'restaurant' });
    expect(matches[0]?.worker).toEqual(worker); // unknown keys (a phone) are stripped by the contract
  });

  it('a 404 before the first PUT is a ServiceError NOT_FOUND', async () => {
    const s = fakeServer(() => problem(404, 'NOT_FOUND'));
    const mp = marketplaceClient({ baseUrl: 'https://mp.test', privateKeyPem: priv, fetch: s.fetchImpl });
    await expect(mp.myProfile(workerContext(U))).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' });
  });

  describe('worker search', () => {
    const CARD = {
      userId: U,
      firstName: 'Ana',
      lastInitial: 'R',
      photoUrl: null,
      positions: ['SERVER'],
      townCodes: ['SAN_JUAN'],
      ratingAvg: null,
      ratingCount: 0,
      phoneVerified: true,
    };

    it('carries the restaurant tenant and search:read, and builds the query string from the filters', async () => {
      const s = fakeServer(() => Response.json({ items: [CARD], nextCursor: 'abc' }));
      const mp = marketplaceClient({ baseUrl: 'https://mp.test', privateKeyPem: priv, fetch: s.fetchImpl });
      const ctx = restaurantContext({ userId: U, restaurantId: R, role: 'OWNER' });
      const page = await mp.searchWorkers(ctx, {
        restaurantId: R,
        positionCode: 'SERVER',
        townCode: 'SAN_JUAN',
        from: '2027-03-05T13:00:00.000Z',
        to: '2027-03-05T17:00:00.000Z',
        minRating: 4,
        q: 'ana',
      });
      expect(page.items[0]!.firstName).toBe('Ana');
      expect(page.nextCursor).toBe('abc');

      const req = s.seen[0]!;
      expect(req.method).toBe('GET');
      const url = new URL(req.url);
      expect(url.pathname).toBe('/api/v1/search/workers');
      expect(Object.fromEntries(url.searchParams)).toEqual({
        restaurantId: R,
        positionCode: 'SERVER',
        townCode: 'SAN_JUAN',
        from: '2027-03-05T13:00:00.000Z',
        to: '2027-03-05T17:00:00.000Z',
        minRating: '4',
        q: 'ana',
      });
      const t = await claims(req, 'marketplace');
      expect(t.tenantId).toBe(R);
      expect(t.userId).toBe(U);
      expect(t.scopes).toContain('search:read');
    });

    it('omits unset filters from the query string', async () => {
      const s = fakeServer(() => Response.json({ items: [], nextCursor: null }));
      const mp = marketplaceClient({ baseUrl: 'https://mp.test', privateKeyPem: priv, fetch: s.fetchImpl });
      await mp.searchWorkers(restaurantContext({ userId: U, restaurantId: R, role: 'MANAGER' }), { restaurantId: R });
      expect([...new URL(s.seen[0]!.url).searchParams.keys()]).toEqual(['restaurantId']);
    });

    it('a response that breaks the page contract is not passed on', async () => {
      const s = fakeServer(() => Response.json({ items: [{ ...CARD, phoneVerified: 'yes' }], nextCursor: null }));
      const mp = marketplaceClient({ baseUrl: 'https://mp.test', privateKeyPem: priv, fetch: s.fetchImpl });
      await expect(
        mp.searchWorkers(restaurantContext({ userId: U, restaurantId: R, role: 'OWNER' }), { restaurantId: R }),
      ).rejects.toBeInstanceOf(ServiceUnavailableError);
    });

    it('a STAFF caller cannot search: the scopes do not include search:read', () => {
      expect(restaurantContext({ userId: U, restaurantId: R, role: 'STAFF' }).scopes).not.toContain('search:read');
    });
  });
});

describe('marketplace postings client', () => {
  it('createPosting carries the tenant, postings:write and the Idempotency-Key', async () => {
    const dto = {
      id: 'p1',
      restaurant: { id: R, name: 'La Placita', slug: 'la-placita', townCode: 'SAN_JUAN', logoUrl: null, ratingAvg: null, tipPolicy: 'POOLED', tipNote: null },
      positionCode: 'SERVER',
      startAt: SHIFT.startAt,
      endAt: SHIFT.endAt,
      hourlyRateCents: 1500,
      estimatedPayCents: 6000,
      tipPolicy: 'POOLED',
      tipNote: null,
      note: null,
      status: 'OPEN',
    };
    const s = fakeServer(() => Response.json(dto, { status: 201 }));
    const mp = marketplaceClient({ baseUrl: 'https://mp.test', privateKeyPem: priv, fetch: s.fetchImpl });
    const ctx = restaurantContext({ userId: U, restaurantId: R, role: 'OWNER' });
    const key = '00000000-0000-4000-8000-00000000abcd';
    await mp.createPosting(ctx, { restaurantId: R, positionCode: 'SERVER', startAt: SHIFT.startAt, endAt: SHIFT.endAt, hourlyRateCents: 1500 }, key);
    expect(s.seen[0]!.headers.get('idempotency-key')).toBe(key);
    const t = await claims(s.seen[0]!, 'marketplace');
    expect(t.tenantId).toBe(R);
    expect(t.scopes).toContain('postings:write');
  });
});

describe('marketplace ratings, blocks and reports client (T611)', () => {
  const MATCH = '00000000-0000-4000-8000-000000000031';
  const OTHER_WORKER = '00000000-0000-4000-8000-0000000000e2';
  const RATING = {
    id: '00000000-0000-4000-8000-0000000000b1',
    matchId: MATCH,
    raterRole: 'WORKER',
    stars: 4,
    comment: null,
    createdAt: '2027-03-06T04:00:00.000Z',
  };
  const BLOCK = { userId: U, restaurantId: R, blockedBy: 'WORKER', createdAt: '2027-03-01T12:00:00.000Z' };

  it('rate POSTs the body to /ratings with ratings:write, and parses the rating', async () => {
    const s = fakeServer(() => Response.json(RATING, { status: 201 }));
    const mp = marketplaceClient({ baseUrl: 'https://mp.test', privateKeyPem: priv, fetch: s.fetchImpl });
    const res = await mp.rate(workerContext(U), { matchId: MATCH, stars: 4 });
    expect(res).toEqual(RATING);
    expect(s.seen[0]!.method).toBe('POST');
    expect(new URL(s.seen[0]!.url).pathname).toBe('/api/v1/ratings');
    expect(await s.seen[0]!.json()).toEqual({ matchId: MATCH, stars: 4 });
    const t = await claims(s.seen[0]!, 'marketplace');
    expect(t.userId).toBe(U);
    expect(t.tenantId).toBeNull();
    expect(t.scopes).toContain('ratings:write');
  });

  it('ratingsForMatch GETs /ratings?matchId= and parses the list', async () => {
    const s = fakeServer(() => Response.json([RATING]));
    const mp = marketplaceClient({ baseUrl: 'https://mp.test', privateKeyPem: priv, fetch: s.fetchImpl });
    await expect(mp.ratingsForMatch(workerContext(U), MATCH)).resolves.toEqual([RATING]);
    expect(s.seen[0]!.method).toBe('GET');
    expect(Object.fromEntries(new URL(s.seen[0]!.url).searchParams)).toEqual({ matchId: MATCH });
  });

  it('a rating response that breaks its contract is not passed on', async () => {
    const s = fakeServer(() => Response.json([{ ...RATING, stars: 9 }]));
    const mp = marketplaceClient({ baseUrl: 'https://mp.test', privateKeyPem: priv, fetch: s.fetchImpl });
    await expect(mp.ratingsForMatch(workerContext(U), MATCH)).rejects.toBeInstanceOf(ServiceUnavailableError);
  });

  it('blockRestaurant is the worker side: user-level profile:write, body { restaurantId }', async () => {
    const s = fakeServer(() => Response.json(BLOCK, { status: 201 }));
    const mp = marketplaceClient({ baseUrl: 'https://mp.test', privateKeyPem: priv, fetch: s.fetchImpl });
    await expect(mp.blockRestaurant(workerContext(U), R)).resolves.toEqual(BLOCK);
    expect(s.seen[0]!.url).toBe('https://mp.test/api/v1/blocks');
    expect(await s.seen[0]!.json()).toEqual({ restaurantId: R });
    const t = await claims(s.seen[0]!, 'marketplace');
    expect(t.tenantId).toBeNull();
    expect(t.scopes).toContain('profile:write');
  });

  it('blockWorker is the restaurant side: POST /blocks/restaurant with the tenant and postings:write', async () => {
    const s = fakeServer(() => Response.json({ ...BLOCK, userId: U, blockedBy: 'RESTAURANT' }, { status: 201 }));
    const mp = marketplaceClient({ baseUrl: 'https://mp.test', privateKeyPem: priv, fetch: s.fetchImpl });
    await mp.blockWorker(restaurantContext({ userId: U, restaurantId: R, role: 'MANAGER' }), U);
    expect(s.seen[0]!.url).toBe('https://mp.test/api/v1/blocks/restaurant');
    expect(await s.seen[0]!.json()).toEqual({ workerUserId: U });
    const t = await claims(s.seen[0]!, 'marketplace');
    expect(t.tenantId).toBe(R);
    expect(t.scopes).toEqual(expect.arrayContaining(['profile:write', 'postings:write']));
  });

  it('unblockRestaurant and unblockWorker DELETE /blocks with their own query key and return { removed }', async () => {
    const s = fakeServer(() => Response.json({ removed: true }));
    const mp = marketplaceClient({ baseUrl: 'https://mp.test', privateKeyPem: priv, fetch: s.fetchImpl });
    await expect(mp.unblockRestaurant(workerContext(U), R)).resolves.toEqual({ removed: true });
    await expect(mp.unblockWorker(restaurantContext({ userId: U, restaurantId: R, role: 'OWNER' }), U)).resolves.toEqual({ removed: true });
    expect(s.seen[0]!.method).toBe('DELETE');
    expect(Object.fromEntries(new URL(s.seen[0]!.url).searchParams)).toEqual({ restaurantId: R });
    expect(Object.fromEntries(new URL(s.seen[1]!.url).searchParams)).toEqual({ workerUserId: U });
  });

  it('listBlocks sends the side as a query value and parses the list', async () => {
    const s = fakeServer(() => Response.json([BLOCK]));
    const mp = marketplaceClient({ baseUrl: 'https://mp.test', privateKeyPem: priv, fetch: s.fetchImpl });
    await expect(mp.listBlocks(workerContext(U), 'worker')).resolves.toEqual([BLOCK]);
    expect(new URL(s.seen[0]!.url).searchParams.get('side')).toBe('worker');
  });

  it('report POSTs one target to /reports and returns only id and createdAt', async () => {
    const s = fakeServer(() => Response.json({ id: 'r1', createdAt: '2027-03-06T04:00:00.000Z' }, { status: 201 }));
    const mp = marketplaceClient({ baseUrl: 'https://mp.test', privateKeyPem: priv, fetch: s.fetchImpl });
    await expect(mp.report(workerContext(U), { restaurantId: R, reason: 'Pagos tardíos' })).resolves.toEqual({ id: 'r1', createdAt: '2027-03-06T04:00:00.000Z' });
    expect(s.seen[0]!.url).toBe('https://mp.test/api/v1/reports');
    expect(await s.seen[0]!.json()).toEqual({ restaurantId: R, reason: 'Pagos tardíos' });
  });

  it('a 429 on report is a ServiceError RATE_LIMITED the caller can show', async () => {
    const s = fakeServer(() => problem(429, 'RATE_LIMITED'));
    const mp = marketplaceClient({ baseUrl: 'https://mp.test', privateKeyPem: priv, fetch: s.fetchImpl });
    await expect(mp.report(workerContext(U), { subjectUserId: OTHER_WORKER, reason: 'x' })).rejects.toMatchObject({ status: 429, code: 'RATE_LIMITED' });
  });
});

describe('marketplace recommendation client (T606)', () => {
  const POSTING = {
    id: 'p1',
    restaurant: { id: R, name: 'La Placita', slug: 'la-placita', townCode: 'SAN_JUAN', logoUrl: null, ratingAvg: null, tipPolicy: 'POOLED', tipNote: null },
    positionCode: 'SERVER',
    startAt: SHIFT.startAt,
    endAt: SHIFT.endAt,
    hourlyRateCents: 1500,
    estimatedPayCents: 6000,
    tipPolicy: 'POOLED',
    tipNote: null,
    note: null,
    status: 'OPEN',
  };
  const RANKED_WORKER = {
    userId: U,
    firstName: 'Ana',
    lastInitial: 'R',
    photoUrl: null,
    positions: ['SERVER'],
    townCodes: ['SAN_JUAN'],
    ratingAvg: 4.8,
    ratingCount: 10,
    phoneVerified: true,
    availability: { windows: [{ startAt: SHIFT.startAt, endAt: SHIFT.endAt }] },
    score: 0.71,
    reasons: ['matching.reason.available', 'matching.reason.top_rated'],
  };

  it('recommendGaps: GET the gap with search:read and the restaurant tenant; the ranked workers are validated', async () => {
    const s = fakeServer(() => Response.json([RANKED_WORKER]));
    const mp = marketplaceClient({ baseUrl: 'https://mp.test', privateKeyPem: priv, fetch: s.fetchImpl });
    const out = await mp.recommendGaps(restaurantContext({ userId: U, restaurantId: R, role: 'OWNER' }), 'p1');
    expect(out[0]!.reasons).toContain('matching.reason.available');
    expect(out[0]!.score).toBe(0.71);
    expect(s.seen[0]!.method).toBe('GET');
    expect(s.seen[0]!.url).toBe('https://mp.test/api/v1/recommendations/gaps/p1');
    const t = await claims(s.seen[0]!, 'marketplace');
    expect(t.tenantId).toBe(R);
    expect(t.scopes).toEqual(expect.arrayContaining(['search:read', 'postings:write']));
  });

  it('recommendGaps: a response that breaks the ranked-worker contract is not passed on', async () => {
    const s = fakeServer(() => Response.json([{ ...RANKED_WORKER, score: 'high' }]));
    const mp = marketplaceClient({ baseUrl: 'https://mp.test', privateKeyPem: priv, fetch: s.fetchImpl });
    await expect(mp.recommendGaps(restaurantContext({ userId: U, restaurantId: R, role: 'OWNER' }), 'p1')).rejects.toBeInstanceOf(
      ServiceUnavailableError,
    );
  });

  it('recommendForMe: GET for-me as the worker (profile:read, no tenant); ranked postings are validated', async () => {
    const s = fakeServer(() => Response.json([{ ...POSTING, score: 0.5, reasons: ['matching.reason.available'] }]));
    const mp = marketplaceClient({ baseUrl: 'https://mp.test', privateKeyPem: priv, fetch: s.fetchImpl });
    const out = await mp.recommendForMe(workerContext(U));
    expect(out[0]!.id).toBe('p1');
    expect(s.seen[0]!.url).toBe('https://mp.test/api/v1/recommendations/for-me');
    const t = await claims(s.seen[0]!, 'marketplace');
    expect(t.tenantId).toBeNull();
    expect(t.scopes).toContain('profile:read');
  });

  it('recommendForMe: a posting without a score is not passed on', async () => {
    const s = fakeServer(() => Response.json([{ ...POSTING, reasons: [] }]));
    const mp = marketplaceClient({ baseUrl: 'https://mp.test', privateKeyPem: priv, fetch: s.fetchImpl });
    await expect(mp.recommendForMe(workerContext(U))).rejects.toBeInstanceOf(ServiceUnavailableError);
  });
});

describe('notifications client (M7)', () => {
  const PREFS = { channels: { PUSH: true, SMS: false, EMAIL: true }, quietHours: { startMinute: 1320, endMinute: 420 }, smsOptedOut: false };

  it('preferences: user-level token for notifications with notify:send, no tenant', async () => {
    const s = fakeServer(() => Response.json(PREFS));
    const n = notificationsClient({ baseUrl: 'https://nt.test', privateKeyPem: priv, fetch: s.fetchImpl });
    expect(await n.myPreferences(workerContext(U))).toEqual(PREFS);
    const req = s.seen[0]!;
    expect(req.method).toBe('GET');
    expect(new URL(req.url).pathname).toBe('/api/v1/preferences/me');
    const t = await claims(req, 'notifications');
    expect(t.userId).toBe(U);
    expect(t.tenantId ?? null).toBeNull();
    expect(t.scopes).toContain('notify:send');
  });

  it('putMyPreferences sends the body; an answer carrying anything else is rejected by the contract', async () => {
    const s = fakeServer(() => Response.json(PREFS));
    const n = notificationsClient({ baseUrl: 'https://nt.test', privateKeyPem: priv, fetch: s.fetchImpl });
    await n.putMyPreferences(workerContext(U), { channels: PREFS.channels, quietHours: PREFS.quietHours });
    expect(s.seen[0]!.method).toBe('PUT');
    expect(await s.seen[0]!.json()).toEqual({ channels: PREFS.channels, quietHours: PREFS.quietHours });

    const bad = fakeServer(() => Response.json({ ...PREFS, smsOptedOut: 'no' }));
    const n2 = notificationsClient({ baseUrl: 'https://nt.test', privateKeyPem: priv, fetch: bad.fetchImpl });
    await expect(n2.myPreferences(workerContext(U))).rejects.toBeInstanceOf(ServiceUnavailableError);
  });

  it('push subscribe/unsubscribe: POST and DELETE /push-subscriptions, 204', async () => {
    const s = fakeServer(() => new Response(null, { status: 204 }));
    const n = notificationsClient({ baseUrl: 'https://nt.test', privateKeyPem: priv, fetch: s.fetchImpl });
    const sub = { endpoint: 'https://push.example/abc', keys: { p256dh: 'p', auth: 'a' } };
    expect(await n.subscribePush(workerContext(U), sub)).toBeUndefined();
    expect(await n.unsubscribePush(workerContext(U), { endpoint: sub.endpoint })).toBeUndefined();
    expect(s.seen.map((r) => [r.method, new URL(r.url).pathname])).toEqual([
      ['POST', '/api/v1/push-subscriptions'],
      ['DELETE', '/api/v1/push-subscriptions'],
    ]);
  });

  it('inbox (T1822): GET /deliveries/me with limit and cursor, POST /deliveries/me/seen; user-level, no tenant', async () => {
    const INBOX = {
      items: [
        { id: 'd1', eventId: 'e1', template: 'shift.assigned', title: 'Tienes un turno nuevo', body: 'Lunes 9:00 a.m.', url: '/me/shifts', createdAt: '2026-12-01T12:00:00.000Z', unread: true },
      ],
      nextCursor: null,
      unreadCount: 1,
    };
    const s = fakeServer((req) => (req.method === 'GET' ? Response.json(INBOX) : new Response(null, { status: 204 })));
    const n = notificationsClient({ baseUrl: 'https://nt.test', privateKeyPem: priv, fetch: s.fetchImpl });
    expect(await n.myInbox(workerContext(U), { limit: 20, cursor: 'abc' })).toEqual(INBOX);
    expect(await n.markInboxSeen(workerContext(U), '2026-12-01T12:00:00.000Z')).toBeUndefined();
    const get = new URL(s.seen[0]!.url);
    expect(get.pathname).toBe('/api/v1/deliveries/me');
    expect(Object.fromEntries(get.searchParams)).toEqual({ limit: '20', cursor: 'abc' });
    expect([s.seen[1]!.method, new URL(s.seen[1]!.url).pathname]).toEqual(['POST', '/api/v1/deliveries/me/seen']);
    expect(await s.seen[1]!.json()).toEqual({ upTo: '2026-12-01T12:00:00.000Z' });
    const t = await claims(s.seen[0]!, 'notifications');
    expect(t.tenantId ?? null).toBeNull();
    expect(t.scopes).toContain('notify:send');
  });
});

describe('payments client (M8)', () => {
  it('startOnboarding: POST /accounts as the worker (payments:write, no tenant); myAccount: GET /accounts/me', async () => {
    const s = fakeServer((req) =>
      req.method === 'POST'
        ? Response.json({ onboardingUrl: 'https://connect.stripe.com/setup/e/acct_1/abc' })
        : Response.json({ detailsSubmitted: true, chargesEnabled: false, payoutsEnabled: true }),
    );
    const p = paymentsClient({ baseUrl: 'https://pay.test', privateKeyPem: priv, fetch: s.fetchImpl });
    expect(await p.startOnboarding(workerContext(U))).toEqual({ onboardingUrl: 'https://connect.stripe.com/setup/e/acct_1/abc' });
    expect(await p.myAccount(workerContext(U))).toMatchObject({ payoutsEnabled: true });
    expect(s.seen.map((r) => [r.method, new URL(r.url).pathname])).toEqual([
      ['POST', '/api/v1/accounts'],
      ['GET', '/api/v1/accounts/me'],
    ]);
    const t = await claims(s.seen[0]!, 'payments');
    expect(t.userId).toBe(U);
    expect(t.tenantId ?? null).toBeNull();
    expect(t.scopes).toEqual(expect.arrayContaining(['payments:read', 'payments:write']));
  });

  it('an onboarding link that is not https on stripe.com is rejected by the contract', async () => {
    for (const onboardingUrl of ['javascript:alert(1)', 'http://connect.stripe.com/x', 'https://stripe.com.evil.test/x', 'https://evil.test/connect.stripe.com']) {
      const s = fakeServer(() => Response.json({ onboardingUrl }));
      const p = paymentsClient({ baseUrl: 'https://pay.test', privateKeyPem: priv, fetch: s.fetchImpl });
      await expect(p.startOnboarding(workerContext(U))).rejects.toBeInstanceOf(ServiceUnavailableError);
    }
  });
});

describe('payments client, restaurant side and earnings (T804)', () => {
  it('paths, query strings and the restaurant tenant are what Payments expects', async () => {
    const s = fakeServer((req) => {
      const path = new URL(req.url).pathname;
      if (path.endsWith('/payment-methods/setup')) return Response.json({ clientSecret: 'seti_1_secret_x' });
      if (path.endsWith('/payment-methods/confirm')) return Response.json({ saved: true });
      if (path.endsWith('/payment-methods')) return Response.json({ brand: 'visa', last4: '4242' });
      if (path.endsWith('/charges')) return Response.json({ feeEnabled: false, items: [] });
      if (path.endsWith('/earnings')) return Response.json({ items: [] });
      if (path.endsWith('/pricing/quote')) return Response.json({ payCents: 9000, feeCents: 0, totalChargeCents: 9000, feeEnabled: false });
      return new Response(null, { status: 404 });
    });
    const p = paymentsClient({ baseUrl: 'https://pay.test', privateKeyPem: priv, fetch: s.fetchImpl });
    const ctx = { userId: U, tenantId: R, scopes: ['payments:read', 'payments:write'] };
    expect(await p.setupPaymentMethod(ctx)).toEqual({ clientSecret: 'seti_1_secret_x' });
    expect(await p.confirmPaymentMethod(ctx, 'seti_1')).toEqual({ saved: true });
    expect(await p.paymentMethod(ctx)).toEqual({ brand: 'visa', last4: '4242' });
    expect(await p.charges(ctx, R)).toEqual({ feeEnabled: false, items: [] });
    expect(await p.quote(ctx, 1800, 300)).toMatchObject({ payCents: 9000 });
    expect(await p.earnings(workerContext(U), { from: '2027-03-01T00:00:00.000Z' })).toEqual({ items: [] });
    const urls = s.seen.map((r) => { const u = new URL(r.url); return `${r.method} ${u.pathname}${u.search}`; });
    expect(urls).toEqual([
      'POST /api/v1/payment-methods/setup',
      'POST /api/v1/payment-methods/confirm',
      'GET /api/v1/payment-methods',
      `GET /api/v1/charges?restaurantId=${R}`,
      'GET /api/v1/pricing/quote?hourlyRateCents=1800&minutes=300',
      'GET /api/v1/earnings?from=2027-03-01T00%3A00%3A00.000Z',
    ]);
    expect((await claims(s.seen[0]!, 'payments')).tenantId).toBe(R);
  });

  it('owners and managers carry payments scopes for their restaurant; staff do not', async () => {
    const { restaurantScopes } = await import('./actor');
    expect(restaurantScopes('MANAGER')).toEqual(expect.arrayContaining(['payments:read', 'payments:write']));
    expect(restaurantScopes('OWNER')).toEqual(expect.arrayContaining(['payments:write']));
    expect(restaurantScopes('STAFF')).not.toContain('payments:write');
    expect(restaurantScopes('STAFF')).not.toContain('payments:read');
  });
});
