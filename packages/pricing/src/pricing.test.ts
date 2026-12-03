import { describe, expect, it } from "vitest";
import {
  PricingError,
  estimatePay,
  payForMinutes,
  quote,
  type FeeConfig,
} from "./index";

const OFF: FeeConfig = { enabled: false, bps: 0, minCents: 0, maxCents: 0 };

describe("payForMinutes", () => {
  it.each([
    [1525, 7, 178],
    [1000, 3, 50],
    [1000, 90, 1500],
    [999, 1, 17],
    [1, 30, 1],
    [1, 29, 0],
    [1500, 0, 0],
  ])("rate %i for %i minutes -> %i", (rate, minutes, expected) => {
    expect(payForMinutes(rate, minutes)).toBe(expected);
  });

  it("rejects invalid inputs", () => {
    expect(() => payForMinutes(0, 10)).toThrow(PricingError);
    expect(() => payForMinutes(12.5, 10)).toThrow(PricingError);
    expect(() => payForMinutes(1000, -1)).toThrow(PricingError);
    expect(() => payForMinutes(1000, 1.5)).toThrow(PricingError);
    expect(() => payForMinutes(Number.MAX_SAFE_INTEGER, 60)).toThrow(PricingError);
  });
});

describe("quote", () => {
  it("fee disabled ignores bps and yields zero fee", () => {
    const q = quote({
      hourlyRateCents: 1500,
      minutes: 60,
      fee: { enabled: false, bps: 1000, minCents: 0, maxCents: 0 },
    });
    expect(q).toEqual({ payCents: 1500, feeCents: 0, totalChargeCents: 1500, feeEnabled: false });
  });

  it.each([
    ["plain bps", { enabled: true, bps: 1000, minCents: 0, maxCents: 0 }, 150],
    ["min clamp", { enabled: true, bps: 100, minCents: 50, maxCents: 0 }, 50],
    ["max clamp", { enabled: true, bps: 5000, minCents: 0, maxCents: 300 }, 300],
    ["zero pay has no fee", { enabled: true, bps: 1000, minCents: 50, maxCents: 0 }, 0],
  ])("%s", (_label, fee, expectedFee) => {
    const minutes = _label === "zero pay has no fee" ? 0 : 60;
    const q = quote({ hourlyRateCents: 1500, minutes, fee });
    expect(q.feeCents).toBe(expectedFee);
    expect(q.totalChargeCents).toBe(q.payCents + expectedFee);
    expect(q.feeEnabled).toBe(true);
  });

  it("rejects invalid fee configs", () => {
    const base = { hourlyRateCents: 1500, minutes: 60 };
    expect(() => quote({ ...base, fee: { enabled: true, bps: 10001, minCents: 0, maxCents: 0 } })).toThrow(PricingError);
    expect(() => quote({ ...base, fee: { enabled: true, bps: -1, minCents: 0, maxCents: 0 } })).toThrow(PricingError);
    expect(() => quote({ ...base, fee: { enabled: true, bps: 1.5, minCents: 0, maxCents: 0 } })).toThrow(PricingError);
    expect(() => quote({ ...base, fee: { enabled: true, bps: 100, minCents: 500, maxCents: 300 } })).toThrow(PricingError);
    expect(() => quote({ ...base, fee: { enabled: true, bps: 100, minCents: -5, maxCents: 0 } })).toThrow(PricingError);
  });

  it("property: invariants hold over seeded random inputs", () => {
    // mulberry32: small seeded PRNG, no dependency.
    let seed = 0x5eed1234;
    const rand = () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const int = (lo: number, hi: number) => lo + Math.floor(rand() * (hi - lo + 1));

    for (let i = 0; i < 2000; i++) {
      const hourlyRateCents = int(1, 100_000);
      const minutes = int(0, 24 * 60);
      const minCents = int(0, 5000);
      const maxCents = rand() < 0.5 ? 0 : int(minCents, minCents + 20000);
      const fee: FeeConfig = {
        enabled: rand() < 0.7,
        bps: int(0, 10000),
        minCents,
        maxCents,
      };
      const q = quote({ hourlyRateCents, minutes, fee });
      const pay = payForMinutes(hourlyRateCents, minutes);
      const otherFee: FeeConfig = { enabled: !fee.enabled, bps: 0, minCents: 0, maxCents: 0 };

      expect(q.payCents).toBe(pay);
      expect(quote({ hourlyRateCents, minutes, fee: otherFee }).payCents).toBe(pay);
      expect(q.totalChargeCents).toBe(q.payCents + q.feeCents);
      if (maxCents > 0) expect(q.feeCents).toBeLessThanOrEqual(maxCents);
      expect(Number.isInteger(q.payCents)).toBe(true);
      expect(Number.isInteger(q.feeCents)).toBe(true);
      expect(Number.isInteger(q.totalChargeCents)).toBe(true);
      if (!fee.enabled || pay === 0) expect(q.feeCents).toBe(0);
    }
  });

  it("quote with fee off equals pay only", () => {
    expect(quote({ hourlyRateCents: 1000, minutes: 90, fee: OFF }).totalChargeCents).toBe(1500);
  });
});

describe("estimatePay", () => {
  it("8h shift at 1500 cents/h", () => {
    expect(estimatePay(1500, "2026-01-05T08:00:00Z", "2026-01-05T16:00:00Z")).toBe(12000);
  });

  it("overnight shift from ISO strings is 4h", () => {
    expect(estimatePay(1500, "2026-01-05T22:00:00Z", "2026-01-06T02:00:00Z")).toBe(6000);
  });

  it("accepts Date objects", () => {
    expect(estimatePay(1500, new Date(0), new Date(60 * 60000))).toBe(1500);
  });

  it("throws when end is not after start", () => {
    expect(() => estimatePay(1500, "2026-01-05T16:00:00Z", "2026-01-05T08:00:00Z")).toThrow(PricingError);
    expect(() => estimatePay(1500, "2026-01-05T08:00:00Z", "2026-01-05T08:00:00Z")).toThrow(PricingError);
  });

  it("throws on invalid dates", () => {
    expect(() => estimatePay(1500, "not a date", "2026-01-05T08:00:00Z")).toThrow(PricingError);
    expect(() => estimatePay(1500, new Date("x"), new Date(0))).toThrow(PricingError);
  });
});
