// Runtime wiring (T700, SMS and email in T702). Web Push arrives in T701, so PUSH stays unconfigured and every
// delivery falls through to SMS or is recorded as SKIPPED (NO_CHANNEL). SMS is live only behind the kill switch
// FEATURE_SMS_NOTIFICATIONS; email is wired for the console and never reachable (no addresses yet).
import { NotConfiguredChannel, type Channel, type ChannelName } from '../channels/channel';
import { ConsoleEmailSender, EmailChannel } from '../channels/email/email';
import { ConsoleSmsSender, TwilioSmsSender } from '../channels/sms/sender';
import { SmsChannel } from '../channels/sms/sms';
import type { NotifyDeps } from '../domain/notify';
import { db } from './db';
import { env } from './env';

export function channels(): Partial<Record<ChannelName, Channel>> {
  const cfg = env();
  // Links in messages go to the web app (Core), never to this service's own APP_URL.
  const sender =
    cfg.SMS_PROVIDER === 'twilio'
      ? new TwilioSmsSender({
          accountSid: cfg.TWILIO_ACCOUNT_SID ?? '',
          authToken: cfg.TWILIO_AUTH_TOKEN ?? '',
          messagingServiceSid: cfg.TWILIO_MESSAGING_SERVICE_SID ?? '',
        })
      : new ConsoleSmsSender();
  return {
    PUSH: new NotConfiguredChannel('PUSH'),
    SMS: new SmsChannel({
      prisma: db(),
      sender,
      enabled: cfg.FEATURE_SMS_NOTIFICATIONS === true,
      dailyCapPerUser: cfg.SMS_DAILY_CAP_PER_USER,
      appUrl: cfg.CORE_URL ?? '',
    }),
    EMAIL: new EmailChannel({ sender: new ConsoleEmailSender(), appUrl: cfg.CORE_URL ?? '' }),
  };
}

export function notifyDeps(): NotifyDeps {
  return { prisma: db(), channels: channels(), now: () => new Date() };
}
