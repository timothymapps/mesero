// Reports on real Postgres: exactly one target, no self-reports, the stored row, and five per reporter per day.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createMarketplaceTestDb, MARKETPLACE_TEST_DB_URL, type MarketplaceTestDb } from '../../test/marketplace-test-db';
import { MarketplaceError } from '../../server/errors';
import type { OfferActor } from '../offers/offers';
import { NOW, OWNER, R, R2, W1, W2, resetMarketplace } from '../ratings/test-seed';
import { createReport, REPORTS_PER_DAY, type ReportDeps } from './reports';

const run = MARKETPLACE_TEST_DB_URL ? describe : describe.skip;

const worker = (userId: string): OfferActor => ({ userId, tenantId: undefined, scopes: ['profile:write'] });
const owner: OfferActor = { userId: OWNER, tenantId: R, scopes: ['profile:write', 'postings:write'] };

async function expectCode(p: Promise<unknown>, code: string): Promise<void> {
  const err = await p.then(
    () => undefined,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(MarketplaceError);
  expect((err as MarketplaceError).code).toBe(code);
}

run('reports (real Postgres)', () => {
  let t: MarketplaceTestDb;
  let deps: ReportDeps;

  beforeAll(async () => {
    t = await createMarketplaceTestDb();
  });
  afterAll(async () => {
    await t?.close();
  });
  beforeEach(async () => {
    await resetMarketplace(t);
    deps = { prisma: t.prisma, now: () => NOW };
  });

  it('exactly one target: both or neither is a 400 VALIDATION', async () => {
    await expectCode(createReport(deps, worker(W1), { subjectUserId: W2, restaurantId: R, reason: 'x' }), 'VALIDATION');
    await expectCode(createReport(deps, worker(W1), { reason: 'x' }), 'VALIDATION');
    expect((await t.query(`SELECT count(*)::int AS n FROM report`)).rows).toEqual([{ n: 0 }]);
  });

  it('cannot report yourself: a 422 for your own user id, or for your own restaurant', async () => {
    await expectCode(createReport(deps, worker(W1), { subjectUserId: W1, reason: 'yo' }), 'UNPROCESSABLE');
    await expectCode(createReport(deps, owner, { restaurantId: R, reason: 'mi sitio' }), 'UNPROCESSABLE');
  });

  it('stores the report with the reporter, one target and the trimmed reason; the reply is only id and createdAt', async () => {
    const aboutWorker = await createReport(deps, owner, { subjectUserId: W1, reason: '  No llegó al turno  ' });
    expect(Object.keys(aboutWorker).sort()).toEqual(['createdAt', 'id']);
    expect(aboutWorker.createdAt).toBe(NOW.toISOString());
    const restaurant = await createReport(deps, worker(W1), { restaurantId: R2, reason: 'Pagos tardíos' });
    expect(restaurant.id).not.toBe(aboutWorker.id);
    const rows = (
      await t.query(`SELECT reporter_id, target_user_id, target_restaurant_id, reason FROM report ORDER BY reason`)
    ).rows;
    expect(rows).toEqual([
      { reporter_id: OWNER, target_user_id: W1, target_restaurant_id: null, reason: 'No llegó al turno' },
      { reporter_id: W1, target_user_id: null, target_restaurant_id: R2, reason: 'Pagos tardíos' },
    ]);
  });

  it('at most five reports per reporter per day: the sixth is 429 RATE_LIMITED with Retry-After', async () => {
    for (let i = 0; i < REPORTS_PER_DAY; i++) {
      await createReport(deps, worker(W1), { subjectUserId: W2, reason: `motivo ${i}` });
    }
    const sixth = await createReport(deps, worker(W1), { subjectUserId: W2, reason: 'otro' }).then(
      () => undefined,
      (e: unknown) => e,
    );
    expect(sixth).toMatchObject({ code: 'RATE_LIMITED', status: 429 });
    expect((sixth as MarketplaceError).retryAfterSeconds).toBeGreaterThan(0);
    expect((await t.query(`SELECT count(*)::int AS n FROM report WHERE reporter_id = $1`, [W1])).rows).toEqual([{ n: 5 }]);
    // The limit is per reporter: someone else can still report.
    await expect(createReport(deps, owner, { subjectUserId: W1, reason: 'aparte' })).resolves.toBeTruthy();
  });

  it('invalid attempts (422, 400) do not use up the daily allowance', async () => {
    for (let i = 0; i < 6; i++) {
      await createReport(deps, worker(W1), { subjectUserId: W1, reason: 'yo' }).catch(() => undefined);
    }
    await expect(createReport(deps, worker(W1), { subjectUserId: W2, reason: 'válido' })).resolves.toBeTruthy();
  });
});
