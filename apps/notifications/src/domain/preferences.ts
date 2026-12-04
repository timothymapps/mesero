// The caller's notification preferences (T700). GET/PUT /api/v1/preferences/me.
// One switch per channel and one quiet-hours window (stored on every channel row; the API shows one).
// smsOptedOut is read-only here: only the SMS provider's STOP/START (T702) changes it. Nothing about the phone
// number itself is ever returned.
import { PutPreferencesBody, type NotificationPreferencesDto } from '@mesero/contracts';
import type { PrismaClient } from '../generated/prisma/client';
import { parseInput } from '../server/errors';

const CHANNELS = ['PUSH', 'SMS', 'EMAIL'] as const;

export async function getPreferences(prisma: PrismaClient, userId: string): Promise<NotificationPreferencesDto> {
  const [rows, sms] = await Promise.all([
    prisma.preference.findMany({ where: { userId } }),
    prisma.smsContact.findUnique({ where: { userId }, select: { optedOut: true } }),
  ]);
  const channels = Object.fromEntries(
    CHANNELS.map((c) => [c, rows.find((r) => r.channel === c)?.enabled ?? true]),
  ) as NotificationPreferencesDto['channels'];
  const withWindow = rows.find((r) => r.quietStart !== null && r.quietEnd !== null);
  return {
    channels,
    quietHours: withWindow ? { startMinute: withWindow.quietStart!, endMinute: withWindow.quietEnd! } : null,
    smsOptedOut: sms?.optedOut ?? false,
  };
}

export async function putPreferences(prisma: PrismaClient, userId: string, input: unknown): Promise<NotificationPreferencesDto> {
  const body = parseInput(PutPreferencesBody, input);
  const quietStart = body.quietHours?.startMinute ?? null;
  const quietEnd = body.quietHours?.endMinute ?? null;
  await prisma.$transaction(
    CHANNELS.map((channel) => {
      const enabled = body.channels[channel] ?? true;
      return prisma.preference.upsert({
        where: { userId_channel: { userId, channel } },
        create: { userId, channel, enabled, quietStart, quietEnd },
        update: { enabled, quietStart, quietEnd },
      });
    }),
  );
  return getPreferences(prisma, userId);
}
