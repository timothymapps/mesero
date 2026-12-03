import type { PrismaClient } from '../../generated/prisma/client';
import type { OtpSendStore } from './otp-limits';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** OtpSendStore on core.otp_send. Serialized per phone number with a transaction advisory lock. */
export function prismaOtpStore(prisma: PrismaClient): OtpSendStore {
  return {
    checkAndRecord: ({ phoneE164, ip, now }, decide) =>
      prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'otp:' + phoneE164}))`;
        const hourAgo = new Date(now.getTime() - HOUR);
        const [phoneLastHour, ipLastHour, allLastDay] = await Promise.all([
          tx.otpSend.count({ where: { phoneE164, sentAt: { gt: hourAgo } } }),
          ip ? tx.otpSend.count({ where: { ip, sentAt: { gt: hourAgo } } }) : Promise.resolve(0),
          tx.otpSend.count({ where: { sentAt: { gt: new Date(now.getTime() - DAY) } } }),
        ]);
        const decision = decide({ phoneLastHour, ipLastHour, allLastDay });
        if (decision.allowed) await tx.otpSend.create({ data: { phoneE164, ip, sentAt: now } });
        return decision;
      }),
  };
}
