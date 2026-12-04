// Money and time helpers for the payments and earnings pages (T804). Integer arithmetic only: never floats for money.

/** "7:05" for 425 minutes. */
export function formatMinutes(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${h}:${String(m).padStart(2, '0')}`;
}

/** Pay for `minutes` at `hourlyRateCents`: rate × minutes ÷ 60, rounded half up (same rule as packages/pricing). */
export function payForMinutes(hourlyRateCents: number, minutes: number): number {
  const numerator = hourlyRateCents * minutes * 2 + 60;
  return Math.floor(numerator / 120);
}

/** Splits total minutes into the hour and minute fields of the confirmation form. */
export function splitMinutes(minutes: number): { hours: number; minutes: number } {
  return { hours: Math.floor(minutes / 60), minutes: minutes % 60 };
}
