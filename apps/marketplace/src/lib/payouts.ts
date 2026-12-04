// Payouts gate (T609). A worker may not apply to or accept a paid posting unless Payments reports payouts enabled
// for them (api.md). Payments arrives in T802; until then every worker passes. Every posting has an hourly rate,
// so every posting counts as paid.
export interface PayoutsGate {
  payoutsEnabled(userId: string): Promise<boolean>;
}

/** Stub until T802 (Payments `GET /accounts/me`). */
export const payoutsNotRequiredYet: PayoutsGate = { payoutsEnabled: () => Promise.resolve(true) };
