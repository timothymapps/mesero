// T401 routes: service auth, tenant rule, Idempotency-Key, 409 OCCUPIED without detail, expire cron auth.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '../../generated/prisma/client';
import { POST as reservePOST } from '../../app/api/v1/occupancy/reserve/route';
import { POST as commitPOST } from '../../app/api/v1/occupancy/[reservationId]/commit/route';
import { DELETE as releaseDELETE } from '../../app/api/v1/occupancy/[reservationId]/route';
import { POST as checkManyPOST } from '../../app/api/v1/occupancy/check-many/route';
import { GET as expireGET } from '../../app/api/internal/occupancy/expire/route';
import { CALENDAR_TEST_DB_URL, createCalendarTestDb, type CalendarTestDb } from '../../test/calendar-test-db';
import { apiRequest, authFor, expectProblem, makeKeys, noParams, type TestKeys } from '../../test/http-fixtures';

const state = vi.hoisted(() => ({
  prisma: undefined as unknown as PrismaClient,
  publicKeys: {} as Record<string, string>,
  now: new Date('2027-03-01T12:00:00.000Z'),
}));
vi.mock('../../lib/env', () => ({ env: () => ({ SERVICE_PUBLIC_KEYS: state.publicKeys, CRON_SECRET: 'cron-test' }) }));
vi.mock('./deps', () => ({ occupancyDeps: () => ({ prisma: state.prisma, now: () => state.now, defaultTtlSeconds: 300 }) }));

const run = CALENDAR_TEST_DB_URL ? describe : describe.skip;

const W = '00000000-0000-4000-8000-0000000000e1';
const R_A = '00000000-0000-4000-8000-0000000000a1';
const R_B = '00000000-0000-4000-8000-0000000000a2';
const CALLER = '00000000-0000-4000-8000-0000000000d1'; // acting manager
const RESERVE = ['occupancy:reserve'];
const SLOT = { startAt: '2027-03-05T13:00:00.000Z', endAt: '2027-03-05T17:00:00.000Z' };
const withRes = (reservationId: string) => ({ params: Promise.resolve({ reservationId }) });

run('occupancy routes (real Postgres)', () => {
  let t: CalendarTestDb;
  let keys: TestKeys;

  beforeAll(async () => {
    keys = await makeKeys();
    state.publicKeys = { workforce: keys.pub, web: keys.pub };
    t = await createCalendarTestDb();
    state.prisma = t.prisma;
  });
  afterAll(async () => {
    await t?.close();
  });
  beforeEach(async () => {
    await t.query('DELETE FROM occupancy_block; DELETE FROM outbox_event');
  });

  const reserveAs = async (tenant: string | undefined, restaurantId: string, key: string | null = randomUUID(), slot = SLOT) =>
    reservePOST(
      apiRequest('POST', '/occupancy/reserve', {
        headers: { ...(await authFor(keys, CALLER, RESERVE, tenant)), ...(key ? { 'idempotency-key': key } : {}) },
        body: { userId: W, restaurantId, ...slot },
      }),
      noParams(),
    );

  it('201 with { reservationId, expiresAt }; the same key replays with Idempotent-Replayed', async () => {
    const key = randomUUID();
    const first = await reserveAs(R_A, R_A, key);
    expect(first.status).toBe(201);
    const dto = (await first.json()) as { reservationId: string; expiresAt: string };
    expect(Object.keys(dto).sort()).toEqual(['expiresAt', 'reservationId']);
    const again = await reserveAs(R_A, R_A, key);
    expect(again.status).toBe(201);
    expect(again.headers.get('idempotent-replayed')).toBe('true');
    expect(await again.json()).toEqual(dto);
  });

  it('409 OCCUPIED for the second restaurant, with no detail', async () => {
    expect((await reserveAs(R_A, R_A)).status).toBe(201);
    const body = await expectProblem(await reserveAs(R_B, R_B), 409, 'OCCUPIED');
    expect(body.detail).toBeUndefined();
    expect(JSON.stringify(body)).not.toContain(R_A);
  });

  it('401 without a token; 403 without the scope; 403 FORBIDDEN_TENANT for another or missing tenant', async () => {
    const anon = await reservePOST(apiRequest('POST', '/occupancy/reserve', { body: { userId: W, restaurantId: R_A, ...SLOT } }), noParams());
    expect(anon.status).toBe(401);
    const noScope = await reservePOST(
      apiRequest('POST', '/occupancy/reserve', {
        headers: { ...(await authFor(keys, CALLER, ['occupancy:read'], R_A)), 'idempotency-key': randomUUID() },
        body: { userId: W, restaurantId: R_A, ...SLOT },
      }),
      noParams(),
    );
    expect(noScope.status).toBe(403);
    await expectProblem(await reserveAs(R_B, R_A), 403, 'FORBIDDEN_TENANT');
    await expectProblem(await reserveAs(undefined, R_A), 403, 'FORBIDDEN_TENANT');
  });

  it('400 VALIDATION without an Idempotency-Key, with a bad body, or with a TTL above 600', async () => {
    await expectProblem(await reserveAs(R_A, R_A, null), 400, 'VALIDATION');
    await expectProblem(await reserveAs(R_A, R_A, randomUUID(), { startAt: SLOT.endAt, endAt: SLOT.startAt }), 400, 'VALIDATION');
    const ttl = await reservePOST(
      apiRequest('POST', '/occupancy/reserve', {
        headers: { ...(await authFor(keys, CALLER, RESERVE, R_A)), 'idempotency-key': randomUUID() },
        body: { userId: W, restaurantId: R_A, ...SLOT, ttlSeconds: 601 },
      }),
      noParams(),
    );
    await expectProblem(ttl, 400, 'VALIDATION');
  });

  it('commit → 204; another tenant gets 404; release → 204 and is idempotent', async () => {
    const { reservationId } = (await (await reserveAs(R_A, R_A)).json()) as { reservationId: string };
    const shiftId = randomUUID();
    const commitAs = async (tenant: string) =>
      commitPOST(
        apiRequest('POST', `/occupancy/${reservationId}/commit`, { headers: await authFor(keys, CALLER, RESERVE, tenant), body: { shiftId } }),
        withRes(reservationId),
      );
    await expectProblem(await commitAs(R_B), 404, 'NOT_FOUND');
    expect((await commitAs(R_A)).status).toBe(204);
    const kind = (await t.query('SELECT kind, source_id FROM occupancy_block WHERE id = $1', [reservationId])).rows[0];
    expect(kind).toEqual({ kind: 'SHIFT', source_id: shiftId });

    const releaseAs = async (tenant: string) =>
      releaseDELETE(apiRequest('DELETE', `/occupancy/${reservationId}`, { headers: await authFor(keys, CALLER, RESERVE, tenant) }), withRes(reservationId));
    expect((await releaseAs(R_B)).status).toBe(204);
    expect((await t.query('SELECT 1 FROM occupancy_block')).rowCount).toBe(1);
    expect((await releaseAs(R_A)).status).toBe(204);
    expect((await releaseAs(R_A)).status).toBe(204);
    expect((await t.query('SELECT 1 FROM occupancy_block')).rowCount).toBe(0);
  });

  it('check-many answers free/busy only (scope occupancy:read, no tenant needed)', async () => {
    await reserveAs(R_A, R_A);
    const res = await checkManyPOST(
      apiRequest('POST', '/occupancy/check-many', {
        headers: await authFor(keys, CALLER, ['occupancy:read']),
        body: { items: [{ userId: W, ...SLOT }, { userId: randomUUID(), ...SLOT }] },
      }),
      noParams(),
    );
    expect(res.status).toBe(200);
    const out = (await res.json()) as { userId: string; free: boolean }[];
    expect(out.map((o) => o.free)).toEqual([false, true]);
    expect(Object.keys(out[0]!).sort()).toEqual(['free', 'userId']);
  });

  it('expire cron route: 401 without the secret; purges with it', async () => {
    const url = 'http://calendar.test/api/internal/occupancy/expire';
    expect((await expireGET(new Request(url))).status).toBe(401);
    expect((await expireGET(new Request(url, { headers: { authorization: 'Bearer nope' } }))).status).toBe(401);
    await reserveAs(R_A, R_A);
    state.now = new Date(state.now.getTime() + 3600_000);
    const ok = await expireGET(new Request(url, { headers: { authorization: 'Bearer cron-test' } }));
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ purged: 1 });
  });
});
