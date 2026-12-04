// The ledger (T801; postings in T803, see docs/payments.md "Ledger"). Each posting is a set of lines for one
// payment that balances on its own; the database also refuses to commit an unbalanced payment (deferred trigger).
import type { Prisma } from '../../generated/prisma/client';

export type LedgerAccount = 'RESTAURANT_RECEIVABLE' | 'WORKER_PAYABLE' | 'PLATFORM_FEE' | 'STRIPE_FEES' | 'PLATFORM_CASH' | 'PLATFORM_LOSS';

export interface LedgerLine {
  account: LedgerAccount;
  debit?: number;
  credit?: number;
}

export class UnbalancedPostingError extends Error {
  constructor(readonly debits: number, readonly credits: number) {
    super(`unbalanced posting: debits ${debits} != credits ${credits}`);
    this.name = 'UnbalancedPostingError';
  }
}

/** Writes one balanced posting for `paymentId` inside the caller's transaction. Zero lines are dropped. */
export async function post(tx: Prisma.TransactionClient, paymentId: string, memo: string, lines: LedgerLine[]): Promise<void> {
  const rows = lines
    .map((l) => ({ account: l.account, debit: l.debit ?? 0, credit: l.credit ?? 0 }))
    .filter((l) => l.debit !== 0 || l.credit !== 0);
  for (const r of rows) {
    if (!Number.isSafeInteger(r.debit) || !Number.isSafeInteger(r.credit) || r.debit < 0 || r.credit < 0 || (r.debit > 0 && r.credit > 0)) {
      throw new Error('a ledger line is a non-negative integer debit or credit, not both');
    }
  }
  const debits = rows.reduce((s, r) => s + r.debit, 0);
  const credits = rows.reduce((s, r) => s + r.credit, 0);
  if (debits !== credits) throw new UnbalancedPostingError(debits, credits);
  if (rows.length === 0) return;
  await tx.ledgerEntry.createMany({ data: rows.map((r) => ({ ...r, paymentId, memo })) });
}

/** Debits minus credits per account for one payment (positive = debit balance). */
export async function balances(tx: Prisma.TransactionClient, paymentId: string): Promise<Partial<Record<LedgerAccount, number>>> {
  const rows = await tx.ledgerEntry.groupBy({ by: ['account'], where: { paymentId }, _sum: { debit: true, credit: true } });
  return Object.fromEntries(rows.map((r) => [r.account, (r._sum.debit ?? 0) - (r._sum.credit ?? 0)]));
}
