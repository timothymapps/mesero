// Runtime wiring. Web Push (T701) is configured when VAPID_PRIVATE_KEY is set to a real key; otherwise PUSH reports
// itself unconfigured and deliveries fall through (SKIPPED, NO_CHANNEL). SMS arrives in T702.
import { NotConfiguredChannel, type Channel, type ChannelName } from '../channels/channel';
import { WebPushChannel, webPushSender } from '../channels/push/push';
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
  return { PUSH: pushChannel(), SMS: new NotConfiguredChannel('SMS') };
}

export function notifyDeps(): NotifyDeps {
  return { prisma: db(), channels: channels(), now: () => new Date() };
}
