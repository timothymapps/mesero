// T302 HTTP routes on real Postgres (throwaway schema): auth, scopes, tenancy, validation, happy paths,
// Idempotency-Key replay over HTTP, keyset pagination, and no internal fields in responses.
// Handlers are called directly; the env (trusted keys) and the shift deps (Calendar stub) are replaced.
import { randomUUID } from 'node:crypto';
import { signServiceToken } from '@mesero/service-auth';
import { exportPKCS8, exportSPKI, generateKeyPair } from 'jose';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '../../../generated/prisma/client';
import { InMemoryCalendar } from '../../../server/shifts/calendar';
import { createWorkforceTestDb, WORKFORCE_TEST_DB_URL, type WorkforceTestDb } from '../../../test/workforce-test-db';
import { GET as staffGET } from './staff/route';
import { GET as shiftsGET, POST as shiftsPOST } from './shifts/route';
import { DELETE as shiftDELETE, GET as shiftGET, PATCH as shiftPATCH } from './shifts/[id]/route';
import { POST as assignPOST } from './shifts/[id]/assign/route';
import { POST as unassignPOST } from './shifts/[id]/unassign/route';
import { POST as publishPOST } from './shifts/publish/route';

const state = vi.hoisted(() => ({
  prisma: undefined as unknown as PrismaClient,
  calendar: undefined as unknown as InMemoryCalendar,
  publicKeys: {} as Record<string, string>,
}));

vi.mock('../../../lib/env', () => ({ env: () => ({ SERVICE_PUBLIC_KEYS: state.publicKeys }) }));
vi.mock('../../../lib/deps', () => ({
  shiftDeps: () => ({ prisma: state.prisma, calendar: state.calendar }),
}));

const run = WORKFORCE_TEST_DB_URL ? describe : describe.skip;

const R = '00000000-0000-4000-8000-0000000000a1';
const R2 = '00000000-0000-4000-8000-0000000000a2';
const USER = '00000000-0000-4000-8000-0000000000d1';
const POS = '00000000-0000-4000-8000-0000000000c1';
const ANA = { staffId: '00000000-0000-4000-8000-0000000000b1', userId: '00000000-0000-4000-8000-0000000000e1' };
const BEN = { staffId: '00000000-0000-4000-8000-0000000000b2', userId: '00000000-0000-4000-8000-0000000000e2' };
const ENDED = { staffId: '00000000-0000-4000-8000-0000000000b4', userId: '00000000-0000-4000-8000-0000000000e4' };

const BASE = 'http://workforce.test/api/v1';
const DAY = { from: '2027-01-10T00:00:00.000Z', to: '2027-01-11T00:00:00.000Z' };
const SHIFT = { startAt: '2027-01-10T14:00:00.000Z', endAt: '2027-01-10T22:00:00.000Z' };

const noParams = () => ({ params: Promise.resolve({}) });
const withId = (id: string) => ({ params: Promise.resolve({ id }) });

let priv: string;
let pub: string;
let otherPriv: string;

async function tokenFor(scope: string[], tenant?: string, signWith = priv): Promise<string> {
  return signServiceToken({
    privateKeyPem: signWith,
    iss: 'web',
    aud: 'workforce',
    sub: USER,
    scope,
    ...(tenant ? { tenant } : {}),
  });
}

/** Authorization header for a token with the given scopes and tenant. */
async function auth(scope: string[], tenant?: string): Promise<Record<string, string>> {
  return { authorization: `Bearer ${await tokenFor(scope, tenant)}` };
}

const WRITE = ['shifts:write'];
const READ = ['shifts:read'];

function request(
  method: string,
  path: string,
  opts: { headers?: Record<string, string>; body?: unknown; raw?: string } = {},
): Request {
  const headers: Record<string, string> = { ...(opts.headers ?? {}) };
  let body: string | undefined;
  if (opts.raw !== undefined) {
    body = opts.raw;
    headers['content-type'] = 'application/json';
  } else if (opts.body !== undefined) {
    body = JSON.stringify(opts.body);
    headers['content-type'] = 'application/json';
  }
  return new Request(`${BASE}${path}`, { method, headers, body });
}

async function expectProblem(res: Response, status: number, code: string): Promise<Record<string, unknown>> {
  expect(res.status).toBe(status);
  expect(res.headers.get('content-type')).toBe('application/problem+json');
  const body = (await res.json()) as Record<string, unknown>;
  expect(body).toMatchObject({ status, code });
  return body;
}

const createBody = (over: Record<string, unknown> = {}) => ({ restaurantId: R, positionId: POS, ...SHIFT, ...over });

async function createHttp(body: Record<string, unknown>, headers: Record<string, string> = {}) {
  return shiftsPOST(request('POST', '/shifts', { headers: { ...(await auth(WRITE, R)), ...headers }, body }), noParams());
}

interface ShiftJson {
  id: string;
  restaurantId: string;
  staffId: string | null;
  positionCode: string;
  status: string;
  version: number;
  note: string | null;
}

async function createOk(over: Record<string, unknown> = {}): Promise<ShiftJson> {
  const res = await createHttp(createBody(over));
  expect(res.status).toBe(201);
  return (await res.json()) as ShiftJson;
}

function shiftCtx(id: string) {
  return withId(id);
}

run('workforce HTTP routes (real Postgres)', () => {
  let t: WorkforceTestDb;

  beforeAll(async () => {
    const pair = await generateKeyPair('ES256', { extractable: true });
    priv = await exportPKCS8(pair.privateKey);
    pub = await exportSPKI(pair.publicKey);
    const other = await generateKeyPair('ES256', { extractable: true });
    otherPriv = await exportPKCS8(other.privateKey);
    state.publicKeys = { web: pub };

    t = await createWorkforceTestDb();
    state.prisma = t.prisma;
    await t.query(`INSERT INTO position (id, restaurant_id, code, label) VALUES ($1, $2, 'SERVER', 'Mesero')`, [POS, R]);
    for (const [s, name, status, engagement] of [
      [ANA, 'Ana Ruiz', 'ACTIVE', 'PERMANENT'],
      [BEN, 'Ben Soto', 'ACTIVE', 'PERMANENT'],
      [ENDED, 'Eli Ortiz', 'ENDED', 'PERMANENT'],
    ] as const) {
      await t.query(
        `INSERT INTO staff_ref (membership_id, user_id, restaurant_id, display_name, status, engagement, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, now())`,
        [s.staffId, s.userId, R, name, status, engagement],
      );
    }
  });

  afterAll(async () => {
    await t?.close();
  });

  beforeEach(async () => {
    await t.query('DELETE FROM shift; DELETE FROM outbox_event; DELETE FROM idempotency_key');
    state.calendar = new InMemoryCalendar();
  });

  // ── a. 401 ──
  describe('authentication', () => {
    it('401 UNAUTHENTICATED problem+json without an Authorization header', async () => {
      const res = await shiftsGET(request('GET', `/shifts?restaurantId=${R}&from=${DAY.from}&to=${DAY.to}`), noParams());
      await expectProblem(res, 401, 'UNAUTHENTICATED');
    });

    it('401 for a token signed by a key that is not trusted for the caller', async () => {
      const token = await tokenFor(WRITE, R, otherPriv);
      const res = await shiftsPOST(
        request('POST', '/shifts', { headers: { authorization: `Bearer ${token}` }, body: createBody() }),
        noParams(),
      );
      await expectProblem(res, 401, 'UNAUTHENTICATED');
    });
  });

  // ── b. 403 scope ──
  it('403 FORBIDDEN when the token lacks shifts:write for POST /shifts', async () => {
    const res = await shiftsPOST(
      request('POST', '/shifts', { headers: await auth(READ, R), body: createBody() }),
      noParams(),
    );
    await expectProblem(res, 403, 'FORBIDDEN');
  });

  // ── c. 403 / 404 tenancy ──
  describe('tenancy', () => {
    it('POST /shifts with another restaurant in the body → 403 FORBIDDEN_TENANT', async () => {
      const res = await shiftsPOST(
        request('POST', '/shifts', { headers: await auth(WRITE, R2), body: createBody({ restaurantId: R }) }),
        noParams(),
      );
      await expectProblem(res, 403, 'FORBIDDEN_TENANT');
    });

    it('GET /shifts?restaurantId=A with a tenant-B token → 403', async () => {
      const res = await shiftsGET(
        request('GET', `/shifts?restaurantId=${R}&from=${DAY.from}&to=${DAY.to}`, { headers: await auth(READ, R2) }),
        noParams(),
      );
      await expectProblem(res, 403, 'FORBIDDEN_TENANT');
    });

    it('GET /staff?restaurantId=A with a tenant-B token → 403', async () => {
      const res = await staffGET(
        request('GET', `/staff?restaurantId=${R}`, { headers: await auth(['staff:read'], R2) }),
        noParams(),
      );
      await expectProblem(res, 403, 'FORBIDDEN_TENANT');
    });

    it('a token without a tenant → 403 FORBIDDEN_TENANT on every restaurant route', async () => {
      const res = await shiftsPOST(
        request('POST', '/shifts', { headers: await auth(WRITE), body: createBody() }),
        noParams(),
      );
      await expectProblem(res, 403, 'FORBIDDEN_TENANT');
      const list = await staffGET(request('GET', `/staff?restaurantId=${R}`, { headers: await auth(['staff:read']) }), noParams());
      await expectProblem(list, 403, 'FORBIDDEN_TENANT');
    });

    it('a shift of restaurant A looks missing to a tenant-B token: GET and PATCH → 404 NOT_FOUND', async () => {
      const shift = await createOk();
      const get = await shiftGET(request('GET', `/shifts/${shift.id}`, { headers: await auth(READ, R2) }), shiftCtx(shift.id));
      await expectProblem(get, 404, 'NOT_FOUND');
      const patch = await shiftPATCH(
        request('PATCH', `/shifts/${shift.id}`, { headers: await auth(WRITE, R2), body: { version: 1, note: 'x' } }),
        shiftCtx(shift.id),
      );
      await expectProblem(patch, 404, 'NOT_FOUND');
    });
  });

  // ── d. 400 validation ──
  describe('validation', () => {
    it('endAt before startAt → 400 VALIDATION with a fields object', async () => {
      const res = await createHttp(createBody({ endAt: SHIFT.startAt }));
      const body = await expectProblem(res, 400, 'VALIDATION');
      expect(body.fields).toBeTypeOf('object');
      expect(Object.keys(body.fields as object)).toContain('endAt');
    });

    it('a body that is not JSON → 400 VALIDATION', async () => {
      const res = await shiftsPOST(
        request('POST', '/shifts', { headers: await auth(WRITE, R), raw: '{not json' }),
        noParams(),
      );
      await expectProblem(res, 400, 'VALIDATION');
    });

    it('a malformed Idempotency-Key header → 400 VALIDATION', async () => {
      const res = await createHttp(createBody(), { 'idempotency-key': 'not-a-uuid' });
      await expectProblem(res, 400, 'VALIDATION');
    });

    it('GET /shifts without from → 400 VALIDATION', async () => {
      const res = await shiftsGET(
        request('GET', `/shifts?restaurantId=${R}&to=${DAY.to}`, { headers: await auth(READ, R) }),
        noParams(),
      );
      await expectProblem(res, 400, 'VALIDATION');
    });
  });

  // ── e. happy paths ──
  describe('shift lifecycle over HTTP', () => {
    it('POST /shifts → 201 ShiftDto; GET list and GET by id return it', async () => {
      const created = await createOk({ note: 'Terraza' });
      expect(created).toMatchObject({ restaurantId: R, status: 'DRAFT', staffId: null, positionCode: 'SERVER', version: 1, note: 'Terraza' });

      const list = await shiftsGET(
        request('GET', `/shifts?restaurantId=${R}&from=${DAY.from}&to=${DAY.to}`, { headers: await auth(READ, R) }),
        noParams(),
      );
      expect(list.status).toBe(200);
      const page = (await list.json()) as { items: { id: string }[]; nextCursor: string | null };
      expect(page.items.map((i) => i.id)).toEqual([created.id]);
      expect(page.nextCursor).toBeNull();

      const one = await shiftGET(request('GET', `/shifts/${created.id}`, { headers: await auth(READ, R) }), shiftCtx(created.id));
      expect(one.status).toBe(200);
      expect(await one.json()).toMatchObject({ id: created.id });
    });

    it('PATCH with the current version → 200 and version + 1; a stale version → 409 CONFLICT', async () => {
      const s = await createOk();
      const ok = await shiftPATCH(
        request('PATCH', `/shifts/${s.id}`, { headers: await auth(WRITE, R), body: { version: 1, note: 'nueva nota' } }),
        shiftCtx(s.id),
      );
      expect(ok.status).toBe(200);
      expect(await ok.json()).toMatchObject({ version: 2, note: 'nueva nota' });

      const stale = await shiftPATCH(
        request('PATCH', `/shifts/${s.id}`, { headers: await auth(WRITE, R), body: { version: 1, note: 'tarde' } }),
        shiftCtx(s.id),
      );
      await expectProblem(stale, 409, 'CONFLICT');
    });

    it('assign sets the person; unassign clears it', async () => {
      const s = await createOk();
      const assigned = await assignPOST(
        request('POST', `/shifts/${s.id}/assign`, { headers: await auth(WRITE, R), body: { version: 1, staffId: ANA.staffId } }),
        shiftCtx(s.id),
      );
      expect(assigned.status).toBe(200);
      expect(await assigned.json()).toMatchObject({ staffId: ANA.staffId, userId: ANA.userId, staffName: 'Ana Ruiz', version: 2 });

      const unassigned = await unassignPOST(
        request('POST', `/shifts/${s.id}/unassign`, { headers: await auth(WRITE, R), body: { version: 2 } }),
        shiftCtx(s.id),
      );
      expect(unassigned.status).toBe(200);
      expect(await unassigned.json()).toMatchObject({ staffId: null, staffName: null, version: 3 });
    });

    it('publish moves DRAFT shifts in range to PUBLISHED and returns them', async () => {
      const inRange = await createOk();
      await createOk({ startAt: '2027-01-12T14:00:00.000Z', endAt: '2027-01-12T22:00:00.000Z' });
      const res = await publishPOST(
        request('POST', '/shifts/publish', { headers: await auth(WRITE, R), body: { restaurantId: R, ...DAY } }),
        noParams(),
      );
      expect(res.status).toBe(200);
      const body = (await res.json()) as { published: { id: string; status: string }[] };
      expect(body.published).toHaveLength(1);
      expect(body.published[0]).toMatchObject({ id: inRange.id, status: 'PUBLISHED' });
    });

    it('DELETE → 200 with status CANCELLED', async () => {
      const s = await createOk();
      const res = await shiftDELETE(request('DELETE', `/shifts/${s.id}`, { headers: await auth(WRITE, R) }), shiftCtx(s.id));
      expect(res.status).toBe(200);
      expect(await res.json()).toMatchObject({ id: s.id, status: 'CANCELLED' });
    });

    it('GET /shifts?open=true returns only shifts without a person', async () => {
      const open = await createOk();
      await createOk({ staffId: BEN.staffId });
      const res = await shiftsGET(
        request('GET', `/shifts?restaurantId=${R}&from=${DAY.from}&to=${DAY.to}&open=true`, { headers: await auth(READ, R) }),
        noParams(),
      );
      const page = (await res.json()) as { items: { id: string }[] };
      expect(page.items.map((i) => i.id)).toEqual([open.id]);
    });

    it('GET /staff lists staff with exactly the StaffDto keys (no contact details); status filter works', async () => {
      const res = await staffGET(request('GET', `/staff?restaurantId=${R}`, { headers: await auth(['staff:read'], R) }), noParams());
      expect(res.status).toBe(200);
      const body = (await res.json()) as { items: Record<string, unknown>[] };
      expect(body.items.map((i) => i.displayName)).toEqual(['Ana Ruiz', 'Ben Soto', 'Eli Ortiz']);
      for (const item of body.items) {
        expect(Object.keys(item).sort()).toEqual(['displayName', 'engagement', 'staffId', 'status', 'userId']);
      }

      const active = await staffGET(
        request('GET', `/staff?restaurantId=${R}&status=ACTIVE`, { headers: await auth(['staff:read'], R) }),
        noParams(),
      );
      const activeBody = (await active.json()) as { items: { staffId: string }[] };
      expect(activeBody.items.map((i) => i.staffId)).toEqual([ANA.staffId, BEN.staffId]);
    });
  });

  // ── f. idempotency ──
  describe('Idempotency-Key over HTTP', () => {
    it('same key and body → same shift, second response marked idempotent-replayed', async () => {
      const key = randomUUID();
      const first = await createHttp(createBody(), { 'idempotency-key': key });
      expect(first.status).toBe(201);
      expect(first.headers.get('idempotent-replayed')).toBeNull();
      const a = (await first.json()) as { id: string };

      const second = await createHttp(createBody(), { 'idempotency-key': key });
      expect(second.status).toBe(201);
      expect(second.headers.get('idempotent-replayed')).toBe('true');
      expect(((await second.json()) as { id: string }).id).toBe(a.id);
    });

    it('same key with a different body → 409 IDEMPOTENCY_CONFLICT', async () => {
      const key = randomUUID();
      expect((await createHttp(createBody(), { 'idempotency-key': key })).status).toBe(201);
      const res = await createHttp(createBody({ note: 'otra cosa' }), { 'idempotency-key': key });
      await expectProblem(res, 409, 'IDEMPOTENCY_CONFLICT');
    });
  });

  // ── g. pagination ──
  describe('keyset pagination', () => {
    it('limit=2 returns 2 items and a cursor; following the cursor returns the rest with a null cursor', async () => {
      const ids: string[] = [];
      for (const hour of ['14', '15', '16']) {
        const s = await createOk({ startAt: `2027-01-10T${hour}:00:00.000Z`, endAt: `2027-01-10T${Number(hour) + 1}:00:00.000Z` });
        ids.push(s.id);
      }
      const first = await shiftsGET(
        request('GET', `/shifts?restaurantId=${R}&from=${DAY.from}&to=${DAY.to}&limit=2`, { headers: await auth(READ, R) }),
        noParams(),
      );
      const p1 = (await first.json()) as { items: { id: string }[]; nextCursor: string | null };
      expect(p1.items.map((i) => i.id)).toEqual([ids[0], ids[1]]);
      expect(p1.nextCursor).toBeTypeOf('string');

      const second = await shiftsGET(
        request('GET', `/shifts?restaurantId=${R}&from=${DAY.from}&to=${DAY.to}&limit=2&cursor=${encodeURIComponent(p1.nextCursor!)}`, {
          headers: await auth(READ, R),
        }),
        noParams(),
      );
      const p2 = (await second.json()) as { items: { id: string }[]; nextCursor: string | null };
      expect(p2.items.map((i) => i.id)).toEqual([ids[2]]);
      expect(p2.nextCursor).toBeNull();
    });

    it('a garbage cursor → 400 VALIDATION', async () => {
      const res = await shiftsGET(
        request('GET', `/shifts?restaurantId=${R}&from=${DAY.from}&to=${DAY.to}&cursor=!!garbage!!`, { headers: await auth(READ, R) }),
        noParams(),
      );
      await expectProblem(res, 400, 'VALIDATION');
    });
  });

  // ── h. internal fields never leave the API ──
  it('responses never include reservationId or createdBy', async () => {
    const created = await createOk({ staffId: ANA.staffId });
    const get = await shiftGET(request('GET', `/shifts/${created.id}`, { headers: await auth(READ, R) }), shiftCtx(created.id));
    const list = await shiftsGET(
      request('GET', `/shifts?restaurantId=${R}&from=${DAY.from}&to=${DAY.to}`, { headers: await auth(READ, R) }),
      noParams(),
    );
    const publish = await publishPOST(
      request('POST', '/shifts/publish', { headers: await auth(WRITE, R), body: { restaurantId: R, ...DAY } }),
      noParams(),
    );
    for (const res of [get, list, publish]) {
      const text = await res.text();
      expect(text).not.toContain('"reservationId"');
      expect(text).not.toContain('"createdBy"');
    }
    expect(created).not.toHaveProperty('reservationId');
    expect(created).not.toHaveProperty('createdBy');
  });
});
