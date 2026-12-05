// POST /workers/summaries (T1705): the team-page profiles for a restaurant's own members. Auth, scope, tenant, the
// requested-ids-only rule and "no phone in the body", on real Postgres when MARKETPLACE_TEST_DATABASE_URL is set.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { TeamWorkerSummaryDto, WorkerSummariesDto } from '@mesero/contracts';
import { OWNER, R, R2, W1, W2, resetMarketplace } from '../../../../../domain/ratings/test-seed';
import { apiRequest, authFor, expectProblem, makeKeys } from '../../../../../test/http-fixtures';
import { createMarketplaceTestDb, MARKETPLACE_TEST_DB_URL, type MarketplaceTestDb } from '../../../../../test/marketplace-test-db';

const state = vi.hoisted(() => ({ publicKeys: {} as Record<string, string>, prisma: undefined as unknown }));
vi.mock('../../../../../lib/env', () => ({ env: () => ({ SERVICE_PUBLIC_KEYS: state.publicKeys }) }));
vi.mock('../../../../../lib/db', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../../../lib/db')>()),
  db: () => state.prisma,
}));

const { POST } = await import('./route');

const run = MARKETPLACE_TEST_DB_URL ? describe : describe.skip;
const SCOPE = ['search:read'];
const HIDDEN = '00000000-0000-4000-8000-0000000000e3';
const NO_PROFILE = '00000000-0000-4000-8000-00000000ffff';

run('POST /api/v1/workers/summaries', () => {
  let t: MarketplaceTestDb;
  let keys: Awaited<ReturnType<typeof makeKeys>>;

  beforeAll(async () => {
    keys = await makeKeys();
    state.publicKeys = { web: keys.pub };
    t = await createMarketplaceTestDb();
    state.prisma = t.prisma;
  });
  afterAll(async () => {
    await t?.close();
  });
  beforeEach(async () => {
    await resetMarketplace(t);
    // A member who is not discoverable: the team page still shows them (membership, not discoverability, decides).
    await t.query(
      `INSERT INTO worker_profile (user_id, first_name, last_initial, positions, town_codes, preferred_days, preferred_bands, discoverable, updated_at)
       VALUES ($1, 'Oculta', 'X', '{SERVER}', '{SAN_JUAN}', '{}', '{}', false, now())`,
      [HIDDEN],
    );
  });

  const call = async (body: unknown, tenant: string | null = R, scopes = SCOPE) => {
    const headers = await authFor(keys, OWNER, scopes, tenant ?? undefined);
    return POST(apiRequest('POST', '/workers/summaries', { headers, body }), { params: Promise.resolve({}) });
  };
  const ok = async (body: unknown, tenant: string | null = R) => {
    const res = await call(body, tenant);
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    return (await res.json()) as unknown[];
  };
  const idsOf = (rows: unknown[]) => rows.map((r) => (r as { userId: string }).userId);

  it('401 without a token, 403 without search:read', async () => {
    const req = apiRequest('POST', '/workers/summaries', { body: { restaurantId: R, userIds: [W1] } });
    await expectProblem(await POST(req, { params: Promise.resolve({}) }), 401, 'UNAUTHENTICATED');
    await expectProblem(await call({ restaurantId: R, userIds: [W1] }, R, ['profile:read']), 403, 'FORBIDDEN');
  });

  it('403 FORBIDDEN_TENANT when the token is for another restaurant or has none', async () => {
    await expectProblem(await call({ restaurantId: R, userIds: [W1] }, R2), 403, 'FORBIDDEN_TENANT');
    await expectProblem(await call({ restaurantId: R, userIds: [W1] }, null), 403, 'FORBIDDEN_TENANT');
  });

  it('400 VALIDATION for an empty list or more than 200 ids', async () => {
    await expectProblem(await call({ restaurantId: R, userIds: [] }), 400, 'VALIDATION');
    const many = Array.from({ length: 201 }, (_, i) => `00000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`);
    await expectProblem(await call({ restaurantId: R, userIds: many }), 400, 'VALIDATION');
  });

  it('returns only the requested ids that have a profile, in the order asked, each once', async () => {
    const rows = await ok({ restaurantId: R, userIds: [W2, NO_PROFILE, W1, W2, HIDDEN] });
    expect(idsOf(rows)).toEqual([W2, W1, HIDDEN]);
    // W2 was asked for, W1 and HIDDEN too: nobody else is in the answer.
    expect(idsOf(await ok({ restaurantId: R, userIds: [W1] }))).toEqual([W1]);
    expect(await ok({ restaurantId: R, userIds: [NO_PROFILE] })).toEqual([]);
  });

  it('each item is the team summary (bio, scheduling preferences), and the body carries no phone or contact field', async () => {
    await t.query(`UPDATE worker_profile SET bio = 'Sé de vinos y de mesa.' WHERE user_id = $1`, [W1]);
    const rows = await ok({ restaurantId: R, userIds: [W1, HIDDEN] });
    expect(WorkerSummariesDto.parse(rows)).toHaveLength(2);
    const w1 = rows.find((r) => (r as { userId: string }).userId === W1) as Record<string, unknown>;
    expect(w1.bio).toBe('Sé de vinos y de mesa.');
    for (const row of rows) {
      expect(Object.keys(row as object).every((k) => k in TeamWorkerSummaryDto.shape)).toBe(true);
    }
    // T1601: the member's scheduling preferences for the shift suggestions; never towns or a rate minimum.
    const hidden = rows.find((r) => (r as { userId: string }).userId === HIDDEN) as Record<string, unknown>;
    expect(hidden.schedule).toEqual({ preferredDays: [], preferredBands: [], maxHoursPerWeek: null, minShiftMinutes: null, maxShiftMinutes: null });
    expect(hidden).not.toHaveProperty('townCodes');
    const json = JSON.stringify(rows);
    expect(json).not.toMatch(/phone(?!Verified)|email|\+1|@|surname|lastName/i);
  });

  it('reads a member whose profile is not discoverable and who has no offer, application or match', async () => {
    const rows = await ok({ restaurantId: R, userIds: [HIDDEN] });
    expect(idsOf(rows)).toEqual([HIDDEN]);
  });
});
