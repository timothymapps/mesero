// Email channel (T702). Not reachable yet: Notifications stores no email addresses (Core owns them and nothing
// sends them here), so `available` is false and the pipeline never picks EMAIL. `send` works once an address
// resolver is injected, which is how the tests drive it through the console sender. EMAIL is not in CHANNEL_ORDER.
import type { Channel, SendResult } from '../channel';
import type { Message } from '../../domain/templates';

export type EmailSendResult = { ok: true } | { ok: false; retryable: boolean; code: string };

export interface EmailSender {
  send(to: string, subject: string, text: string): Promise<EmailSendResult>;
}

/** Local development and tests: logs that an email would have gone out, never the address. */
export class ConsoleEmailSender implements EmailSender {
  async send(_to: string, subject: string, text: string): Promise<EmailSendResult> {
    // eslint-disable-next-line no-console -- console provider is for local development; no address logged
    console.log(`[email] console send (${subject.length} chars subject, ${text.length} chars body)`);
    return { ok: true };
  }
}

export interface EmailChannelDeps {
  sender: EmailSender;
  appUrl: string;
  /** Address for a user, or null when there is none. Default: none (the channel is unreachable). */
  addressOf?: (userId: string) => Promise<string | null>;
}

export class EmailChannel implements Channel {
  readonly name = 'EMAIL' as const;

  constructor(private readonly deps: EmailChannelDeps) {}

  async available(): Promise<boolean> {
    return false;
  }

  async send(userId: string, message: Message): Promise<SendResult> {
    const to = await (this.deps.addressOf ?? (async () => null))(userId);
    if (!to) return { ok: false, retryable: false, error: 'NO_ADDRESS' };
    const text = `${message.body}\n\n${this.deps.appUrl.replace(/\/$/, '')}${message.url}`;
    const result = await this.deps.sender.send(to, message.title, text);
    if (result.ok) return { ok: true };
    return { ok: false, retryable: result.retryable, error: result.code };
  }
}
