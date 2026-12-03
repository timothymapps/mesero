/**
 * Pay and platform-fee quotes. All money is integer cents; hourly rates are
 * integer cents per hour. Pure TypeScript, no environment access: callers pass
 * the fee configuration explicitly.
 */

export interface FeeConfig {
  enabled: boolean;
  /** Fee rate in basis points (0..10000). */
  bps: number;
  minCents: number;
  /** 0 means no cap. */
  maxCents: number;
}

export interface Quote {
  payCents: number;
  feeCents: number;
  totalChargeCents: number;
  feeEnabled: boolean;
}

export class PricingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PricingError";
  }
}

const MAX = BigInt(Number.MAX_SAFE_INTEGER);

function requireSafeInt(value: unknown, name: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value)) {
    throw new PricingError(`${name} must be a safe integer`);
  }
  return value;
}

/** Exact round-half-up of n / d for n >= 0, d > 0, returned as a safe integer. */
function divRoundHalfUp(n: bigint, d: bigint): number {
  const q = (2n * n + d) / (2n * d);
  if (q > MAX) {
    throw new PricingError("amount exceeds the safe integer range");
  }
  return Number(q);
}

export function payForMinutes(hourlyRateCents: number, minutes: number): number {
  requireSafeInt(hourlyRateCents, "hourlyRateCents");
  requireSafeInt(minutes, "minutes");
  if (hourlyRateCents <= 0) {
    throw new PricingError("hourlyRateCents must be greater than 0");
  }
  if (minutes < 0) {
    throw new PricingError("minutes must be 0 or greater");
  }
  const product = BigInt(hourlyRateCents) * BigInt(minutes);
  if (product > MAX) {
    throw new PricingError("hourlyRateCents * minutes exceeds the safe integer range");
  }
  return divRoundHalfUp(product, 60n);
}

function validateFee(fee: FeeConfig): void {
  if (typeof fee.enabled !== "boolean") {
    throw new PricingError("fee.enabled must be a boolean");
  }
  requireSafeInt(fee.bps, "fee.bps");
  requireSafeInt(fee.minCents, "fee.minCents");
  requireSafeInt(fee.maxCents, "fee.maxCents");
  if (fee.bps < 0 || fee.bps > 10000) {
    throw new PricingError("fee.bps must be between 0 and 10000");
  }
  if (fee.minCents < 0) {
    throw new PricingError("fee.minCents must be 0 or greater");
  }
  if (fee.maxCents < 0) {
    throw new PricingError("fee.maxCents must be 0 or greater");
  }
  if (fee.maxCents > 0 && fee.minCents > fee.maxCents) {
    throw new PricingError("fee.minCents must not exceed fee.maxCents");
  }
}

export function quote(input: {
  hourlyRateCents: number;
  minutes: number;
  fee: FeeConfig;
}): Quote {
  const { hourlyRateCents, minutes, fee } = input;
  validateFee(fee);
  const payCents = payForMinutes(hourlyRateCents, minutes);

  let feeCents = 0;
  if (fee.enabled && payCents > 0) {
    const raw = divRoundHalfUp(BigInt(payCents) * BigInt(fee.bps), 10000n);
    feeCents = Math.max(raw, fee.minCents);
    if (fee.maxCents > 0) {
      feeCents = Math.min(feeCents, fee.maxCents);
    }
  }

  const totalChargeCents = payCents + feeCents;
  if (!Number.isSafeInteger(totalChargeCents)) {
    throw new PricingError("total charge exceeds the safe integer range");
  }

  return { payCents, feeCents, totalChargeCents, feeEnabled: fee.enabled };
}

function toMillis(value: Date | string, name: string): number {
  const ms = value instanceof Date ? value.getTime() : Date.parse(value);
  if (!Number.isFinite(ms)) {
    throw new PricingError(`${name} is not a valid date`);
  }
  return ms;
}

/** Whole minutes between two instants (floored), priced at the hourly rate. */
export function estimatePay(
  hourlyRateCents: number,
  startAt: Date | string,
  endAt: Date | string,
): number {
  const startMs = toMillis(startAt, "startAt");
  const endMs = toMillis(endAt, "endAt");
  const diffMs = endMs - startMs;
  if (diffMs <= 0) {
    throw new PricingError("endAt must be after startAt");
  }
  // Integer floor division by 60000 ms without relying on float rounding.
  const minutes = (diffMs - (diffMs % 60000)) / 60000;
  return payForMinutes(hourlyRateCents, minutes);
}
