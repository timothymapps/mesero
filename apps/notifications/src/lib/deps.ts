// Runtime wiring (T700; Web Push in T701; SMS and email in T702).
// - PUSH is configured when VAPID_PRIVATE_KEY is a real key; otherwise it reports itself unconfigured.
// - SMS is live only behind the kill switch FEATURE_SMS_NOTIFICATIONS (Twilio or the console sender).
// - EMAIL is wired for the console and never reachable yet (no addresses).
// Deliveries nobody can be reached for are recorded as SKIPPED (NO_CHANNEL).
import { NotConfiguredChannel, type Channel, type ChannelName } from '../channels/channel';
import { ConsoleEmailSender, EmailChannel } from '../channels/email/email';
import { WebPushChannel, webPushSender } from '../channels/push/push';
import { ConsoleSmsSender, TwilioSmsSender } from '../channels/sms/sender';
import { SmsChannel } from '../channels/sms/sms';
import type { NotifyDeps } from '../domain/notify';
import { db } from './db';
import { env } from './env';

let push: { key: string; channel: Channel } | undefined;

/** The PUSH channel, or NotConfigured when VAPID is not set up. The sender is built once per key set. */
function pushChannel(): Channel {
  const { VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT } = env();
  if (!VAPID_PRIVATE_KEY || VAPID_PRIVATE_KEY.startsWith('dev-placeholder')) return new NotConfiguredChannel('PUSH');
  const key = [VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT].join('\n');
  if (!push || push.key !== key) {
    const sender = webPushSender({ publicKey: VAPID_PUBLIC_KEY, privateKey: VAPID_PRIVATE_KEY, subject: VAPID_SUBJECT });
    push = { key, channel: new WebPushChannel({ prisma: db(), sender }) };
  }
  return push.channel;
}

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
    PUSH: pushChannel(),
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
