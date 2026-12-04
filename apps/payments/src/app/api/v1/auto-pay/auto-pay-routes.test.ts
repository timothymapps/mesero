// E36 (T1105) over HTTP: GET and PUT /auto-pay with real service tokens. Only the owner's token carries
// payments:autopay; a manager's token gets 403 on PUT, and another restaurant's token gets FORBIDDEN_TENANT.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { apiRequest, authFor, expectProblem, makeKeys, noParams, type TestKeys } from '../../../../test/http-fixtures';
import { createPaymentsTestDb, PAYMENTS_TEST_DB_URL, type PaymentsTestDb } from '../../../../test/payments-test-db';

const state = vi.hoisted(() => ({ publicKeys: {} as Record<string, string>, prisma: undefined as unknown }));
vi.mock('../../../../lib/env', () => ({ env: () => ({ SERVICE_PUBLIC_KEYS: state.publicKeys }) }));
vi.mock('../../../../lib/db', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../../lib/db')>()), db: () => state.prisma }));

const autoPay = await import('./route');
const run = PAYMENTS_TEST_DB_URL ? describe : describe.skip;
const OWNER_SCOPES = ['payments:read', 'payments:write', 'payments:autopay'];

run('E36 /auto-pay routes (real Postgres)', () => {
  let t: PaymentsTestDb;
  let keys: TestKeys;
  let R: string;
  let OWNER: string;
  const url = () => `/auto-pay?restaurantId=${R}`;

  beforeAll(async () => {
    keys = await makeKeys();
    state.publicKeys = { web: keys.pub };
    t = await createPaymentsTestDb();
    state.prisma = t.prisma;
  });
  afterAll(async () => {
    await t?.close();
  });
  beforeEach(async () => {
    R = randomUUID();
    OWNER = randomUUID();
    state.prisma = t.prisma;
    // A saved card, so ALL can be turned on.
    await t.prisma.customerRef.create({ data: { restaurantId: R, stripeCustomerId: `cus_${R}`, defaultPaymentMethodId: 'pm_card_visa' } });
  });

  it('E36 PUT: 401 without a token; 403 for a manager token; 403 FORBIDDEN_TENANT for another restaurant; 200 for the owner', async () => {
    const body = { mode: 'ALL' };
    expect((await autoPay.PUT(apiRequest('PUT', url(), { body }), noParams())).status).toBe(401);
    const manager = await authFor(keys, randomUUID(), ['payments:read', 'payments:write'], R);
    await expectProblem(await autoPay.PUT(apiRequest('PUT', url(), { headers: manager, body }), noParams()), 403, 'FORBIDDEN');
    const elsewhere = await authFor(keys, OWNER, OWNER_SCOPES, randomUUID());
    await expectProblem(await autoPay.PUT(apiRequest('PUT', url(), { headers: elsewhere, body }), noParams()), 403, 'FORBIDDEN_TENANT');
    const owner = await authFor(keys, OWNER, OWNER_SCOPES, R);
    const res = await autoPay.PUT(apiRequest('PUT', url(), { headers: owner, body }), noParams());
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ mode: 'ALL', workerUserIds: [], hasPaymentMethod: true });
  });

  it('E36 PUT: a body with SELECTED and no workers is a 400; ALL without a card is a 422 with paymentMethod=required', async () => {
    const owner = await authFor(keys, OWNER, OWNER_SCOPES, R);
    await expectProblem(await autoPay.PUT(apiRequest('PUT', url(), { headers: owner, body: { mode: 'SELECTED' } }), noParams()), 400, 'VALIDATION');
    await t.prisma.customerRef.update({ where: { restaurantId: R }, data: { defaultPaymentMethodId: null } });
    const res = await autoPay.PUT(apiRequest('PUT', url(), { headers: owner, body: { mode: 'ALL' } }), noParams());
    const problem = await expectProblem(res, 422, 'UNPROCESSABLE');
    expect(problem.fields).toEqual({ paymentMethod: 'required' });
  });

  it('E36 GET: payments:read and the tenant; the setting is OFF until one is saved', async () => {
    const reader = await authFor(keys, OWNER, ['payments:read'], R);
    const res = await autoPay.GET(apiRequest('GET', url(), { headers: reader }), noParams());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ mode: 'OFF', workerUserIds: [], hasPaymentMethod: true, updatedAt: null });
    const stranger = await authFor(keys, OWNER, ['payments:read'], randomUUID());
    await expectProblem(await autoPay.GET(apiRequest('GET', url(), { headers: stranger }), noParams()), 403, 'FORBIDDEN_TENANT');
  });
});
