/** Per-number / per-IP limits for SMS code sends, plus the daily volume alarm. */

export interface OtpLimits {
  perPhonePerHour: number;
  perIpPerHour: number;
  /** Log an alarm when sends in the last 24 h reach this number (does not block). */
  dailyAlarmThreshold: number;
}

export interface OtpCounts {
  phoneLastHour: number;
  ipLastHour: number;
  allLastDay: number;
}

export type OtpDecision =
  | { allowed: true; alarm: boolean }
  | { allowed: false; reason: 'PHONE_LIMIT' | 'IP_LIMIT' };

/** Pure decision, given counts that do NOT include the send being attempted. */
export function decideOtpSend(counts: OtpCounts, limits: OtpLimits): OtpDecision {
  if (counts.phoneLastHour >= limits.perPhonePerHour) return { allowed: false, reason: 'PHONE_LIMIT' };
  if (counts.ipLastHour >= limits.perIpPerHour) return { allowed: false, reason: 'IP_LIMIT' };
  return { allowed: true, alarm: counts.allLastDay + 1 >= limits.dailyAlarmThreshold };
}

export interface OtpSendStore {
  /**
   * Atomically counts recent sends and, if `decide` allows, records this one.
   * Implementations must serialize per phone number so concurrent requests cannot both pass.
   */
  checkAndRecord(
    input: { phoneE164: string; ip: string | null; now: Date },
    decide: (counts: OtpCounts) => OtpDecision,
  ): Promise<OtpDecision>;
}

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** In-memory store for tests and local experiments only (not shared across instances). */
export function memoryOtpStore(): OtpSendStore & { rows: { phoneE164: string; ip: string | null; at: number }[] } {
  const rows: { phoneE164: string; ip: string | null; at: number }[] = [];
  return {
    rows,
    async checkAndRecord({ phoneE164, ip, now }, decide) {
      const t = now.getTime();
      const decision = decide({
        phoneLastHour: rows.filter((r) => r.phoneE164 === phoneE164 && r.at > t - HOUR).length,
        ipLastHour: ip ? rows.filter((r) => r.ip === ip && r.at > t - HOUR).length : 0,
        allLastDay: rows.filter((r) => r.at > t - DAY).length,
      });
      if (decision.allowed) rows.push({ phoneE164, ip, at: t });
      return decision;
    },
  };
}

/** Client IP as set by the platform proxy (Vercel sets x-real-ip / x-forwarded-for). */
export function clientIp(headers: Headers | undefined | null): string | null {
  if (!headers) return null;
  const real = headers.get('x-real-ip')?.trim();
  if (real) return real.slice(0, 64);
  const fwd = headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  return fwd ? fwd.slice(0, 64) : null;
}
