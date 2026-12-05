// Payout setup of a worker, read from Payments (T1403). Shared by /me/payouts and /me/profile so both agree.
import 'server-only';
import { payments, ServiceError, workerContext } from 'server/clients';

/** none: no account yet · pending: account exists, payouts not enabled · active: payouts enabled · unavailable: outage. */
export type PayoutSetup = 'none' | 'pending' | 'active' | 'unavailable';

export async function readPayoutSetup(userId: string): Promise<PayoutSetup> {
  try {
    const account = await payments().myAccount(workerContext(userId));
    return account.payoutsEnabled ? 'active' : 'pending';
  } catch (e) {
    // 404 NOT_FOUND means onboarding was never started; anything else is an outage.
    return e instanceof ServiceError && e.code === 'NOT_FOUND' ? 'none' : 'unavailable';
  }
}
