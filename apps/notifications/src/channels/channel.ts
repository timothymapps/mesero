// Delivery channels (T700). Push comes in T701, SMS in T702; until a channel is configured it reports itself
// unavailable and the pipeline falls through to the next one (or records the delivery as SKIPPED).
import type { Message } from '../domain/templates';

export type ChannelName = 'PUSH' | 'SMS' | 'EMAIL';

export type SendResult = { ok: true } | { ok: false; retryable: boolean; error: string };

export interface Channel {
  readonly name: ChannelName;
  /** Whether this user can be reached here now (a push subscription, a verified number not opted out, …). */
  available(userId: string): Promise<boolean>;
  /** Sends one message. `error` must not contain the destination (number, endpoint). */
  send(userId: string, message: Message): Promise<SendResult>;
}

/** A channel with no provider configured: never available, never sends. */
export class NotConfiguredChannel implements Channel {
  constructor(readonly name: ChannelName) {}
  async available(): Promise<boolean> {
    return false;
  }
  async send(): Promise<SendResult> {
    return { ok: false, retryable: false, error: 'CHANNEL_NOT_CONFIGURED' };
  }
}

/** Test double: records what it sent; reachability and results are set per test. */
export class FakeChannel implements Channel {
  readonly sent: { userId: string; message: Message }[] = [];
  reachable = new Set<string>();
  next: SendResult[] = [];
  constructor(readonly name: ChannelName) {}
  async available(userId: string): Promise<boolean> {
    return this.reachable.has(userId);
  }
  async send(userId: string, message: Message): Promise<SendResult> {
    const r = this.next.shift() ?? { ok: true };
    if (r.ok) this.sent.push({ userId, message });
    return r;
  }
}
