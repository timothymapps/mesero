// Runtime wiring (T700). Channels are not configured yet: Web Push arrives in T701 and SMS in T702, so every
// delivery is recorded as SKIPPED (NO_CHANNEL) until then.
import { NotConfiguredChannel, type Channel, type ChannelName } from '../channels/channel';
import type { NotifyDeps } from '../domain/notify';
import { db } from './db';

export function channels(): Partial<Record<ChannelName, Channel>> {
  return { PUSH: new NotConfiguredChannel('PUSH'), SMS: new NotConfiguredChannel('SMS') };
}

export function notifyDeps(): NotifyDeps {
  return { prisma: db(), channels: channels(), now: () => new Date() };
}
