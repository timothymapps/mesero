// T303 GET /hours on real Postgres (throwaway schema): auth, scope, tenancy, validation, and hand-computed minutes.
// Shifts are seeded with raw SQL so every status can be set directly. Handlers are called directly.
import { randomUUID } from 'node:crypto';
import { signServiceToken } from '@mesero/service-auth';
import { exportPKCS8, exportSPKI, generateKeyPair } from 'jose';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '../../../generated/prisma/client';
import { createWorkforceTestDb, WORKFORCE_TEST_DB_URL, type WorkforceTestDb } from '../../../test/workforce-test-db';
import { GET as hoursGET } from './hours/route';

const state = vi.hoisted(() => ({
  prisma: undefined as unknown as PrismaClient,
  publicKeys: {} as Record<string, string>,
}));

vi.mock('../../../lib/env', () => ({ env: () => ({ SERVICE_PUBLIC_KEYS: state.publicKeys }) }));
vi.mock('../../../lib/deps', () => ({
  shiftDeps: () => ({ prisma: state.prisma, calendar: undefined }),
}));

const run = WORKFORCE_TEST_DB_URL ? describe : describe.skip;

const R = '00000000-0000-4000-8000-0000000000a1';
const R2 = '00000000-0000-4000-8000-0000000000a2';
const USER = '00000000-0000-4000-8000-0000000000d1';
const POS = '00000000-0000-4000-8000-0000000000c1';
const ANA = { staffId: '00000000-0000-4000-8000-0000000000b1', userId: '00000000-0000-4000-8000-0000000000e1' };
const BEN = { staffId: '00000000-0000-4000-8000-0000000000b2', userId: '00000000-0000-4000-8000-0000000000e2' };

const BASE = 'http://workforce.test/api/v1';
// Puerto Rico is UTC-4 all year: Mon 2027-01-04 00:00 local to Mon 2027-01-18 00:00 local
const RANGE = { from: '2027-01-04T04:00:00.000Z', to: '2027-01-18T04:00:00.000Z' };
const noParams = () => ({ params: Promise.resolve({}) });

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

async function auth(scope: string[], tenant?: string): Promise<Record<string, string>> {
  return { authorization: `Bearer ${await tokenFor(scope, tenant)}` };
}

const HOURS = ['hours:read'];

function request(path: string, headers: Record<string, string> = {}): Request {
  return new Request(`${BASE}${path}`, { method: 'GET', headers });
}

const hoursPath = (over: Record<string, string> = {}) => {
  const q = new URLSearchParams({ restaurantId: R, ...RANGE, ...over });
  return `/hours?${q.toString()}`;
};

async function expectProblem(res: Response, status: number, code: string): Promise<Record<string, unknown>> {
  expect(res.status).toBe(status);
  expect(res.headers.get('content-type')).toBe('application/problem+json');
  const body = (await res.json()) as Record<string, unknown>;
  expect(body).toMatchObject({ status, code });
  return body;
}

interface ShiftSeed {
  staffId: string | null;
  startAt: string;
  endAt: string;
  status: 'DRAFT' | 'PUBLISHED' | 'ASSIGNED' | 'COMPLETED' | 'CANCELLED';
}

run('GET /hours (real Postgres)', () => {
  let t: WorkforceTestDb;

  const seedShifts = async (shifts: ShiftSeed[]) => {
    for (const s of shifts) {
      await t.query(
        `INSERT INTO shift (id, restaurant_id, staff_id, position_id, start_at, end_at, status, source, created_by, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7::"ShiftStatus", 'SCHEDULE', $8, now())`,
        [randomUUID(), R, s.staffId, POS, s.startAt, s.endAt, s.status, USER],
      );
    }
  };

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
    for (const [s, name] of [
      [ANA, 'Ana Ruiz'],
      [BEN, 'Ben Soto'],
    ] as const) {
      await t.query(
        `INSERT INTO staff_ref (membership_id, user_id, restaurant_id, display_name, status, engagement, updated_at)
         VALUES ($1, $2, $3, $4, 'ACTIVE', 'PERMANENT', now())`,
        [s.staffId, s.userId, R, name],
      );
    }
  });

  afterAll(async () => {
    await t?.close();
  });

  beforeEach(async () => {
    await t.query('DELETE FROM shift');
  });

  /** Fixture: Ana 120 min in week 01-04 and 480 min in week 01-11; Ben 90 min in week 01-11. */
  async function seedFixture() {
    await seedShifts([
      // Sunday 2027-01-10 22:00 to Monday 02:00 local: 120 in 01-04, 120 in 01-11
      { staffId: ANA.staffId, startAt: '2027-01-11T02:00:00.000Z', endAt: '2027-01-11T06:00:00.000Z', status: 'PUBLISHED' },
      // Tuesday 10:00-14:00 local: 240 in 01-11 (ASSIGNED)
      { staffId: ANA.staffId, startAt: '2027-01-12T14:00:00.000Z', endAt: '2027-01-12T18:00:00.000Z', status: 'ASSIGNED' },
      // Thursday 10:00-12:00 local: 120 in 01-11 (COMPLETED counts)
      { staffId: ANA.staffId, startAt: '2027-01-14T14:00:00.000Z', endAt: '2027-01-14T16:00:00.000Z', status: 'COMPLETED' },
      // DRAFT and CANCELLED never count, even when they would fit
      { staffId: ANA.staffId, startAt: '2027-01-15T14:00:00.000Z', endAt: '2027-01-15T22:00:00.000Z', status: 'DRAFT' },
      { staffId: ANA.staffId, startAt: '2027-01-16T14:00:00.000Z', endAt: '2027-01-16T18:00:00.000Z', status: 'CANCELLED' },
      // Open shift (no person) never counts
      { staffId: null, startAt: '2027-01-16T14:00:00.000Z', endAt: '2027-01-16T16:00:00.000Z', status: 'PUBLISHED' },
      // Ben: Monday 10:00-11:30 local, ASSIGNED: 90 in 01-11
      { staffId: BEN.staffId, startAt: '2027-01-11T14:00:00.000Z', endAt: '2027-01-11T15:30:00.000Z', status: 'ASSIGNED' },
    ]);
  }

  // ── auth and scope ──
  it('401 UNAUTHENTICATED without an Authorization header', async () => {
    const res = await hoursGET(request(hoursPath()), noParams());
    await expectProblem(res, 401, 'UNAUTHENTICATED');
  });

  it('403 FORBIDDEN when the token lacks hours:read', async () => {
    const res = await hoursGET(request(hoursPath(), await auth(['shifts:read'], R)), noParams());
    await expectProblem(res, 403, 'FORBIDDEN');
  });

  // ── tenancy ──
  it('403 FORBIDDEN_TENANT for a tenant-B token asking about restaurant A', async () => {
    const res = await hoursGET(request(hoursPath(), await auth(HOURS, R2)), noParams());
    await expectProblem(res, 403, 'FORBIDDEN_TENANT');
  });

  it('401 for a token from an untrusted key; 403 FORBIDDEN_TENANT for a trusted token with the wrong tenant', async () => {
    const bad = await signServiceToken({ privateKeyPem: otherPriv, iss: 'web', aud: 'workforce', sub: USER, scope: HOURS, tenant: R });
    const untrusted = await hoursGET(request(hoursPath(), { authorization: `Bearer ${bad}` }), noParams());
    await expectProblem(untrusted, 401, 'UNAUTHENTICATED');
    const wrongTenant = await hoursGET(request(hoursPath(), await auth(HOURS, R2)), noParams());
    await expectProblem(wrongTenant, 403, 'FORBIDDEN_TENANT');
  });

  // ── validation ──
  it('400 VALIDATION when to <= from, with a fields.to message', async () => {
    const res = await hoursGET(
      request(hoursPath({ from: RANGE.to, to: RANGE.from }), await auth(HOURS, R)),
      noParams(),
    );
    const body = await expectProblem(res, 400, 'VALIDATION');
    expect(Object.keys(body.fields as object)).toContain('to');
  });

  it('400 VALIDATION when the range is longer than 366 days', async () => {
    const res = await hoursGET(
      request(hoursPath({ to: '2028-01-10T04:00:00.000Z' }), await auth(HOURS, R)),
      noParams(),
    );
    await expectProblem(res, 400, 'VALIDATION');
  });

  it('400 VALIDATION without from', async () => {
    const q = new URLSearchParams({ restaurantId: R, to: RANGE.to });
    const res = await hoursGET(request(`/hours?${q}`, await auth(HOURS, R)), noParams());
    await expectProblem(res, 400, 'VALIDATION');
  });

  // ── minutes ──
  it('200 with hand-computed minutes; DRAFT and CANCELLED are not counted, COMPLETED is', async () => {
    await seedFixture();
    const res = await hoursGET(request(hoursPath(), await auth(HOURS, R)), noParams());
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await res.json()).toEqual({
      items: [
        { staffId: ANA.staffId, weekStart: '2027-01-04', scheduledMinutes: 120 },
        { staffId: ANA.staffId, weekStart: '2027-01-11', scheduledMinutes: 480 },
        { staffId: BEN.staffId, weekStart: '2027-01-11', scheduledMinutes: 90 },
      ],
    });
  });

  it('staffId filter returns only that person', async () => {
    await seedFixture();
    const res = await hoursGET(request(hoursPath({ staffId: BEN.staffId }), await auth(HOURS, R)), noParams());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      items: [{ staffId: BEN.staffId, weekStart: '2027-01-11', scheduledMinutes: 90 }],
    });
  });

  it('a range that only partly covers a shift counts only the clipped part', async () => {
    await seedFixture();
    // Ana's Sunday shift runs 02:00Z-06:00Z; the range 03:00Z-04:00Z clips it to 60 minutes
    const res = await hoursGET(
      request(hoursPath({ from: '2027-01-11T03:00:00.000Z', to: '2027-01-11T04:00:00.000Z' }), await auth(HOURS, R)),
      noParams(),
    );
    expect(await res.json()).toEqual({
      items: [{ staffId: ANA.staffId, weekStart: '2027-01-04', scheduledMinutes: 60 }],
    });
  });
});
