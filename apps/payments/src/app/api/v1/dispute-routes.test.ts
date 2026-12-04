// T805 routes: dispute needs payments:write (worker or restaurant); the admin routes need payments:admin, which a
// web-issued token never carries.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeStripe } from '../../../domain/payments/gateway';
import { createFromMatch, type PaymentDeps } from '../../../domain/payments/payments';
import { paymentsTx } from '../../../lib/tx';
import { apiRequest, authFor, expectProblem, makeKeys, type TestKeys } from '../../../test/http-fixtures';
import { createPaymentsTestDb, PAYMENTS_TEST_DB_URL, type PaymentsTestDb } from '../../../test/payments-test-db';

const state = vi.hoisted(() => ({ publicKeys: {} as Record<string, string>, deps: undefined as unknown }));
vi.mock('../../../lib/env', () => ({ env: () => ({ SERVICE_PUBLIC_KEYS: state.publicKeys }) }));
vi.mock('../../../lib/deps', () => ({ paymentFlowDeps: () => state.deps, disputeDeps: () => state.deps }));

const dispute = await import('./payments/[matchId]/dispute/route');
const resolve = await import('./admin/payments/[matchId]/resolve/route');
const writeOffRoute = await import('./admin/payments/[matchId]/write-off/route');

const run = PAYMENTS_TEST_DB_URL ? describe : describe.skip;

run('dispute and admin routes (real Postgres)', () => {
  let t: PaymentsTestDb;
  let keys: TestKeys;
  let R: string;
  let W: string;
  let matchId: string;
  const params = () => ({ params: Promise.resolve({ matchId }) });

  beforeAll(async () => {
    keys = await makeKeys();
    state.publicKeys = { web: keys.pub };
    t = await createPaymentsTestDb();
  });
  afterAll(async () => {
    await t?.close();
  });
  beforeEach(async () => {
    R = randomUUID();
    W = randomUUID();
    matchId = randomUUID();
    state.deps = {
      prisma: t.prisma,
      stripe: new FakeStripe(),
      fee: { enabled: false, bps: 0, minCents: 0, maxCents: 0 },
      adjustMaxMinutes: 120,
      autoConfirmHours: 24,
      disputeWindowHours: 48,
      now: () => new Date(),
    } satisfies PaymentDeps & { disputeWindowHours: number };
    await paymentsTx(t.prisma, (tx) =>
      createFromMatch(tx, state.deps as PaymentDeps, { matchId, restaurantId: R, workerUserId: W, hourlyRateCents: 1800, scheduledMinutes: 300, confirmedMinutes: 300, endAt: new Date().toISOString() }),
    );
  });

  it('dispute: 401 without token, 403 without payments:write, 404 for others, 200 for the worker', async () => {
    const body = { reason: 'Faltan horas' };
    expect((await dispute.POST(apiRequest('POST', `/payments/${matchId}/dispute`, { body }), params())).status).toBe(401);
    expect((await dispute.POST(apiRequest('POST', `/payments/${matchId}/dispute`, { headers: await authFor(keys, W, ['payments:read']), body }), params())).status).toBe(403);
    await expectProblem(await dispute.POST(apiRequest('POST', `/payments/${matchId}/dispute`, { headers: await authFor(keys, randomUUID(), ['payments:write']), body }), params()), 404, 'NOT_FOUND');
    const ok = await dispute.POST(apiRequest('POST', `/payments/${matchId}/dispute`, { headers: await authFor(keys, W, ['payments:read', 'payments:write']), body }), params());
    expect(ok.status).toBe(200);
    expect(await ok.json()).toMatchObject({ matchId, status: 'PENDING' });
  });

  it('admin routes: 403 for an owner token with payments:write; payments:admin passes the scope check', async () => {
    const owner = await authFor(keys, randomUUID(), ['payments:read', 'payments:write'], R);
    expect((await resolve.POST(apiRequest('POST', `/admin/payments/${matchId}/resolve`, { headers: owner, body: { reason: 'x', confirmedMinutes: 300 } }), params())).status).toBe(403);
    expect((await writeOffRoute.POST(apiRequest('POST', `/admin/payments/${matchId}/write-off`, { headers: owner }), params())).status).toBe(403);
    const admin = await authFor(keys, randomUUID(), ['payments:admin']);
    await expectProblem(await writeOffRoute.POST(apiRequest('POST', `/admin/payments/${matchId}/write-off`, { headers: admin }), params()), 409, 'CONFLICT');
    await expectProblem(await resolve.POST(apiRequest('POST', `/admin/payments/${matchId}/resolve`, { headers: admin, body: { reason: 'x', confirmedMinutes: 300 } }), params()), 409, 'CONFLICT');
  });
});
