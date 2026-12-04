// The ledger invariants on real Postgres (T801): one-sided non-negative lines (CHECK), every payment balanced at
// commit (deferred constraint trigger), and post() refusing an unbalanced posting before it reaches the database.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createPaymentsTestDb, PAYMENTS_TEST_DB_URL, type PaymentsTestDb } from '../../test/payments-test-db';
import { balances, post, UnbalancedPostingError } from './ledger';

const run = PAYMENTS_TEST_DB_URL ? describe : describe.skip;

run('ledger (real Postgres)', () => {
  let t: PaymentsTestDb;
  let paymentId: string;

  beforeAll(async () => {
    t = await createPaymentsTestDb();
  });
  afterAll(async () => {
    await t?.close();
  });
  beforeEach(async () => {
    const p = await t.prisma.payment.create({
      data: { matchId: randomUUID(), restaurantId: randomUUID(), workerUserId: randomUUID(), hourlyRateCents: 1800, scheduledMinutes: 300, shiftEndAt: new Date() },
    });
    paymentId = p.id;
  });

  it('a balanced posting commits; balances read back per account', async () => {
    await t.prisma.$transaction(async (tx) => {
      await post(tx, paymentId, 'charge', [
        { account: 'PLATFORM_CASH', debit: 9000 },
        { account: 'RESTAURANT_RECEIVABLE', credit: 9000 },
      ]);
    });
    expect(await balances(t.prisma, paymentId)).toEqual({ PLATFORM_CASH: 9000, RESTAURANT_RECEIVABLE: -9000 });
  });

  it('post() refuses an unbalanced posting and writes nothing', async () => {
    await expect(
      t.prisma.$transaction((tx) => post(tx, paymentId, 'bad', [{ account: 'PLATFORM_CASH', debit: 100 }, { account: 'WORKER_PAYABLE', credit: 99 }])),
    ).rejects.toBeInstanceOf(UnbalancedPostingError);
    expect(await t.prisma.ledgerEntry.count({ where: { paymentId } })).toBe(0);
  });

  it('the database refuses to commit an unbalanced payment, even when written directly', async () => {
    await expect(
      t.prisma.$transaction(async (tx) => {
        await tx.ledgerEntry.create({ data: { paymentId, account: 'PLATFORM_CASH', debit: 500 } });
      }),
    ).rejects.toThrow(/does not balance|check_violation|23514/);
    expect(await t.prisma.ledgerEntry.count({ where: { paymentId } })).toBe(0);

    // Deferred: both sides in one transaction, in either order, is fine.
    await t.prisma.$transaction(async (tx) => {
      await tx.ledgerEntry.create({ data: { paymentId, account: 'WORKER_PAYABLE', credit: 500 } });
      await tx.ledgerEntry.create({ data: { paymentId, account: 'PLATFORM_CASH', debit: 500 } });
    });
    // Deleting one side alone is refused too.
    const one = await t.prisma.ledgerEntry.findFirstOrThrow({ where: { paymentId, account: 'PLATFORM_CASH' } });
    await expect(t.prisma.ledgerEntry.delete({ where: { id: one.id } })).rejects.toThrow();
  });

  it('a line is a debit or a credit, never both and never negative', async () => {
    await expect(t.query(`INSERT INTO ledger_entry (id, payment_id, account, debit, credit) VALUES ($1, $2, 'PLATFORM_CASH', 5, 5)`, [randomUUID(), paymentId])).rejects.toMatchObject({ code: '23514' });
    await expect(t.query(`INSERT INTO ledger_entry (id, payment_id, account, debit, credit) VALUES ($1, $2, 'PLATFORM_CASH', -5, 0)`, [randomUUID(), paymentId])).rejects.toMatchObject({ code: '23514' });
    await expect(t.prisma.$transaction((tx) => post(tx, paymentId, 'x', [{ account: 'PLATFORM_CASH', debit: -1, credit: 0 }, { account: 'WORKER_PAYABLE', credit: -1 }]))).rejects.toThrow(/non-negative/);
  });
});
