// Web Push channel (T701). One row per browser subscription (PushSubscription). The payload is the rendered
// message only ({ title, body, url }): no ids, no personal data. A subscription the push service reports gone
// (404/410) is deleted, so it is never tried again.
import * as webpush from 'web-push';
import type { PrismaClient } from '../../generated/prisma/client';
import type { Message } from '../../domain/templates';
import type { Channel, SendResult } from '../channel';

export interface PushTarget {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

/** Sends one encrypted payload. Resolves with the push service's status; throws on network failure. */
export interface PushSender {
  send(sub: PushTarget, payload: string): Promise<{ statusCode: number }>;
}

/** Push messages expire after a day: a phone offline for longer is not told about a stale shift. */
export const PUSH_TTL_SECONDS = 24 * 60 * 60;

export interface WebPushChannelOptions {
  prisma: PrismaClient;
  sender: PushSender;
  now?: () => Date;
}

type Outcome = { kind: 'ok' } | { kind: 'gone' } | { kind: 'retry'; error: string } | { kind: 'rejected' };

export class WebPushChannel implements Channel {
  readonly name = 'PUSH' as const;

  constructor(private readonly opts: WebPushChannelOptions) {}

  async available(userId: string): Promise<boolean> {
    const count = await this.opts.prisma.pushSubscription.count({ where: { userId } });
    return count > 0;
  }

  async send(userId: string, message: Message): Promise<SendResult> {
    const subs = await this.opts.prisma.pushSubscription.findMany({
      where: { userId },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    if (subs.length === 0) return { ok: false, retryable: false, error: 'NO_SUBSCRIPTION' };

    const payload = JSON.stringify({ title: message.title, body: message.body, url: message.url });
    let delivered = 0;
    let retryError: string | undefined;
    let rejected = false;

    for (const sub of subs) {
      const outcome = await this.deliver(sub, payload);
      switch (outcome.kind) {
        case 'ok':
          delivered++;
          break;
        case 'gone':
          await this.opts.prisma.pushSubscription.deleteMany({ where: { id: sub.id } });
          break;
        case 'retry':
          retryError ??= outcome.error;
          break;
        case 'rejected':
          rejected = true;
          break;
      }
    }

    if (delivered > 0) return { ok: true };
    if (retryError !== undefined) return { ok: false, retryable: true, error: retryError };
    if (rejected) return { ok: false, retryable: false, error: 'PUSH_REJECTED' };
    // Every subscription was gone (404/410): nothing left to reach.
    return { ok: false, retryable: false, error: 'NO_SUBSCRIPTION' };
  }

  private async deliver(sub: { endpoint: string; p256dh: string; auth: string }, payload: string): Promise<Outcome> {
    let statusCode: number;
    try {
      ({ statusCode } = await this.opts.sender.send({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, payload));
    } catch (e) {
      // Errors are reported by name only: a message could carry the endpoint.
      return { kind: 'retry', error: `PUSH_NETWORK:${e instanceof Error ? e.name : 'unknown'}` };
    }
    if (statusCode >= 200 && statusCode < 300) return { kind: 'ok' };
    if (statusCode === 404 || statusCode === 410) return { kind: 'gone' };
    if (statusCode === 429) return { kind: 'retry', error: 'PUSH_429' };
    if (statusCode >= 500) return { kind: 'retry', error: `PUSH_${statusCode}` };
    return { kind: 'rejected' };
  }
}

/** The production sender, built on the web-push library. VAPID details are set once per key set. */
export function webPushSender(config: { publicKey: string; privateKey: string; subject: string }): PushSender {
  webpush.setVapidDetails(config.subject, config.publicKey, config.privateKey);
  return {
    async send(sub, payload) {
      try {
        const res = await webpush.sendNotification(sub, payload, { TTL: PUSH_TTL_SECONDS });
        return { statusCode: res.statusCode };
      } catch (e) {
        // web-push throws WebPushError for non-2xx responses; anything else is a network failure and is rethrown.
        const status = (e as { statusCode?: unknown }).statusCode;
        if (typeof status === 'number') return { statusCode: status };
        throw e;
      }
    },
  };
}
